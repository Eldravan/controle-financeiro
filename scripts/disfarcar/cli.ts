/**
 * Disfarça extratos e faturas para mostrar o DESENHO do arquivo sem mostrar os dados.
 * Roda só no computador do usuário, sem internet:
 *
 *   node scripts/disfarcar/cli.ts "C:\pasta\com\os\arquivos"
 *
 * Olha também as subpastas. Grava os .txt numa subpasta "disfarcados". Na tela só aparecem os nomes novos:
 * nunca o conteúdo, nem o nome dos arquivos originais.
 */
import { mkdir, readdir, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { dirname, extname, join, relative, isAbsolute, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { Writable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { extractPdfText, type PdfLibrary, type PdfPage } from '../../src/shared/pdf/extractText.ts'
import { LeakError, maskCsv, Masker, maskOfx, maskPdf, maskSafely } from './mascara.ts'

const PROJECT = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const OUT = 'disfarcados'
const MAX_BYTES = 20 * 1024 * 1024
const KINDS = ['.pdf', '.ofx', '.qfx', '.csv']

/** Erro com texto fixo, que pode aparecer na tela. */
class Aviso extends Error {}

async function main(): Promise<void> {
  const arg = process.argv[2]
  if (!arg) throw new Aviso('Diga a pasta ou o arquivo. Exemplo: node scripts/disfarcar/cli.ts "C:\\pasta"')
  const input = await realpath(arg).catch(() => {
    throw new Aviso('Não achei essa pasta ou arquivo.')
  })
  const isDir = (await stat(input)).isDirectory()
  const folder = isDir ? input : dirname(input)
  const rel = relative(await realpath(PROJECT), folder)
  if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) {
    throw new Aviso('Os arquivos estão dentro da pasta do projeto. Tire eles de lá primeiro.')
  }
  const files = (isDir ? await listFiles(folder, 3) : [input]).filter((f) => KINDS.includes(extname(f).toLowerCase()))
  if (files.length === 0) throw new Aviso('Não achei nenhum arquivo PDF, OFX ou CSV.')

  await mkdir(join(folder, OUT), { recursive: true })
  let masker = new Masker()
  const count: Record<string, number> = {}
  let failed = 0
  for (const file of files) {
    const kind = extname(file).slice(1).toLowerCase()
    const name = `${kind}-${(count[kind] = (count[kind] ?? 0) + 1)}.txt`
    try {
      const done = await maskFile(file, kind, masker)
      masker = done.masker
      await writeFile(join(folder, OUT, name), done.text, 'utf8')
      console.log(`pronto: ${name}`)
    } catch (err) {
      failed++
      // O erro original pode citar o arquivo ou o conteúdo: só aparece texto fixo.
      console.log(`não deu: ${name} (${err instanceof Aviso || err instanceof LeakError ? err.message : `erro ${errorKind(err)}`})`)
    }
  }
  console.log(`\nOs disfarçados estão na subpasta "${OUT}", junto dos originais. Abra e confira antes de mostrar.`)
  if (failed) process.exitCode = 1
}

/** Só o tipo do erro: a mensagem poderia citar o conteúdo. */
function errorKind(err: unknown): string {
  const { name, code } = (err ?? {}) as { name?: unknown; code?: unknown }
  return [name, code].filter((x) => typeof x === 'string' && /^[A-Za-z_]{1,40}$/.test(x)).join(' ') || 'desconhecido'
}

/** Arquivos da pasta e das subpastas, sem seguir atalhos nem voltar ao que já foi disfarçado. */
async function listFiles(folder: string, depth: number): Promise<string[]> {
  const entries = (await readdir(folder, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : 1))
  const files = entries.filter((e) => e.isFile()).map((e) => join(folder, e.name))
  if (depth > 0) {
    for (const e of entries) if (e.isDirectory() && e.name !== OUT) files.push(...(await listFiles(join(folder, e.name), depth - 1)))
  }
  return files
}

async function maskFile(file: string, kind: string, masker: Masker): Promise<{ text: string; masker: Masker }> {
  if ((await stat(file)).size > MAX_BYTES) throw new Aviso('passa de 20 MB')
  const bytes = new Uint8Array(await readFile(file))
  if (kind === 'pdf') {
    const pages = await readPdf(bytes)
    return maskSafely(pages.flatMap((p) => p.items.map((i) => i.text)).join('\n'), (m) => maskPdf(pages, m), masker)
  }
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes)
  }
  return maskSafely(text, (m) => (kind === 'csv' ? maskCsv(text, m) : maskOfx(text, m)), masker)
}

async function readPdf(bytes: Uint8Array): Promise<PdfPage[]> {
  const pdfjs = await loadPdfjs()
  let password: string | null = null
  for (let tries = 0; tries < 4; tries++) {
    // O pdf.js fica com os bytes que recebe: cada tentativa usa uma cópia.
    const result = await extractPdfText(pdfjs, bytes.slice(), password)
    if (result.ok) return result.pages
    if (result.reason === 'sem_texto') throw new Aviso('o PDF é uma imagem, sem texto')
    if (result.reason === 'grande_demais') throw new Aviso('o PDF é grande demais')
    if (result.reason === 'corrompido') throw new Aviso('o PDF não abre')
    password = await askPassword(result.reason === 'senha_errada' ? 'Senha errada. Tente de novo: ' : 'Este PDF tem senha. Digite (ela não aparece): ')
  }
  throw new Aviso('senha errada')
}

async function loadPdfjs(): Promise<PdfLibrary> {
  // Ao carregar, a biblioteca avisa que não consegue desenhar. Aqui só se lê texto.
  const { log, warn } = console
  console.log = console.warn = () => undefined
  try {
    return (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as PdfLibrary
  } finally {
    Object.assign(console, { log, warn })
  }
}

function askPassword(question: string): Promise<string> {
  if (!process.stdin.isTTY) throw new Aviso('o PDF tem senha')
  process.stdout.write(question)
  const muted = new Writable({ write: (_chunk, _enc, done) => done() })
  const rl = createInterface({ input: process.stdin, output: muted, terminal: true })
  return new Promise((done) =>
    rl.question('', (answer) => {
      rl.close()
      process.stdout.write('\n')
      done(answer)
    })
  )
}

main().catch((err: unknown) => {
  console.log(err instanceof Aviso ? err.message : 'Não deu certo. Nada foi mostrado nem enviado.')
  process.exitCode = 1
})
