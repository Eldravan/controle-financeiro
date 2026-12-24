/**
 * Troca tudo que é pessoal por dados falsos do mesmo tamanho.
 *
 * Funciona ao contrário de um "procurar o que é pessoal": só passa o que está na
 * lista permitida (palavras.ts). O resto vira letra ou número sorteado. O sorteio
 * muda a cada execução e a chave não é guardada, então não dá para desfazer.
 *
 * O mesmo texto vira sempre o mesmo falso dentro de uma execução. Assim dá para
 * ver que duas linhas são da mesma loja sem saber qual é.
 */
import { createHmac, randomBytes } from 'node:crypto'
import type { PdfPage } from '../../src/shared/pdf/extractText.ts'
import { MESES, MESES_CURTOS, PALAVRAS } from './palavras.ts'

const DAY = 86_400_000

const TOKEN = new RegExp(
  [
    '(?<iso>\\d{4}-\\d{2}-\\d{2})(?!\\d)',
    '(?<br>\\d{2}/\\d{2}/(?:\\d{4}|\\d{2}))(?!\\d)',
    '(?<frac>\\d{1,2}/\\d{1,2})(?![\\d/])',
    '(?<money>\\d{1,3}(?:\\.\\d{3})+,\\d{2}|\\d+,\\d{2}|\\d+\\.\\d{2})(?!\\d)',
    '(?<word>[\\p{L}\\p{M}]+)',
    '(?<num>\\p{N}+)',
    // Símbolos sem significado conhecido (fontes próprias do PDF) e invisíveis.
    '(?<odd>[^\\P{C}\\n\\t])'
  ].join('|'),
  'gu'
)

export const plain = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()

export class Masker {
  private readonly seed = randomBytes(32)
  /** Todas as datas andam o mesmo número de dias, para manter a ordem e os intervalos. */
  private readonly shift = -(40 + (this.seed.readUInt16BE(0) % 700))
  private readonly monthShift = 1 + (this.seed[2]! % 11)

  /** Texto livre: linha do extrato, célula do CSV, pedaço do PDF. */
  text(input: string): string {
    return input.replace(TOKEN, (...args: unknown[]) => {
      const groups = args[args.length - 1] as Record<string, string | undefined>
      const all = args[args.length - 2] as string
      const offset = args[args.length - 3] as number
      const { iso, br, frac, money, word, num } = groups
      if (iso) return this.date(iso, iso.slice(0, 4), iso.slice(5, 7), iso.slice(8), (y, m, d) => `${y}-${m}-${d}`)
      if (br) {
        const [d, m, y] = br.split('/') as [string, string, string]
        return this.date(br, y.length === 2 ? `20${y}` : y, m, d, (yy, mm, dd) => `${dd}/${mm}/${yy.slice(-y.length)}`)
      }
      if (frac) {
        // "Parcela 5/10" fica: é o desenho que o leitor precisa conhecer. Fora disso pode ser uma data.
        if (/parc(?:ela|\.)?\s*$/i.test(all.slice(0, offset))) return frac
        const [d, m] = frac.split('/') as [string, string]
        return d.length === 2 && m.length === 2 ? this.date(frac, '2026', m, d, (_y, mm, dd) => `${dd}/${mm}`) : this.digits(frac)
      }
      if (money) return this.digits(money)
      if (word) return this.word(word)
      if (num) return /parcela\s*(?:\d{1,2}\s*de\s*)?$/i.test(all.slice(0, offset)) && num.length <= 2 ? num : this.digits(num)
      return '?'
    })
  }

  /** Identificadores: nada passa, nem palavra permitida. */
  id(input: string): string {
    return this.fake('id', input, /[\p{L}\p{M}\p{N}]/u)
  }

  /** Data do OFX: AAAAMMDD, com hora e fuso opcionais. */
  ofxDate(input: string): string {
    const m = /^(\d{4})(\d{2})(\d{2})(\d*)(.*)$/s.exec(input)
    if (!m) return this.text(input)
    const day = this.date(m[1]! + m[2]! + m[3]!, m[1]!, m[2]!, m[3]!, (y, mm, d) => y + mm + d)
    const zone = /^(?:\.0+)?(?:\[[+-]?\d{1,2}(?:\.\d{1,2})?(?::[A-Z]{3,4})?\])?\s*$/.test(m[5]!) ? m[5]! : this.text(m[5]!)
    return day + (/^0*$/.test(m[4]!) ? m[4]! : this.digits(m[4]!)) + zone
  }

  /** Só troca os números; mantém tamanho, sinal e separadores. Zero continua zero. */
  digits(input: string): string {
    return /^[^\p{N}]*(?:0[^\p{N}]*)+$/u.test(input) ? input : this.fake('n', input, /\p{N}/u)
  }

  private word(word: string): string {
    const key = plain(word)
    if (PALAVRAS.has(key)) return word
    for (const list of [MESES, MESES_CURTOS]) {
      const i = list.indexOf(key)
      if (i >= 0) return sameCase(word, list[(i + this.monthShift) % 12]!)
    }
    return this.fake('w', word, /[\p{L}\p{M}]/u)
  }

  private date(raw: string, y: string, m: string, d: string, build: (y: string, m: string, d: string) => string): string {
    const time = Date.UTC(Number(y), Number(m) - 1, Number(d))
    const date = new Date(time)
    if (date.getUTCMonth() !== Number(m) - 1 || date.getUTCDate() !== Number(d) || Number(y) < 1900) return this.digits(raw)
    const [yy, mm, dd] = new Date(time + this.shift * DAY).toISOString().slice(0, 10).split('-') as [string, string, string]
    return build(yy, mm, dd)
  }

  private fake(kind: string, input: string, replace: RegExp): string {
    for (let turn = 0; ; turn++) {
      const pick = this.stream(`${kind}|${kind === 'w' ? plain(input) : input}|${turn}`)
      let first = true
      const out = [...input]
        .map((c) => {
          if (!replace.test(c)) return c
          const wasFirst = first
          first = false
          if (/\p{N}/u.test(c)) return String(wasFirst ? 1 + pick(9) : pick(10))
          const letter = String.fromCharCode(97 + pick(26))
          return c !== c.toLowerCase() ? letter.toUpperCase() : letter
        })
        .join('')
      if (out !== input && plain(out) !== plain(input)) return out
    }
  }

  private stream(label: string): (max: number) => number {
    let block = 0
    let bytes: Buffer = Buffer.alloc(0)
    let i = 0
    return (max) => {
      if (i + 2 > bytes.length) {
        bytes = createHmac('sha256', this.seed).update(`${label}|${block++}`).digest()
        i = 0
      }
      const n = bytes.readUInt16BE(i)
      i += 2
      return n % max
    }
  }
}

function sameCase(model: string, word: string): string {
  if (model === model.toUpperCase()) return word.toUpperCase()
  return model[0] === model[0]!.toUpperCase() ? word[0]!.toUpperCase() + word.slice(1) : word
}

/* ------------------------------------------------------------------ Formatos */

/** Campos do OFX com valores fixos do padrão, sem nada pessoal. */
const FIXED_TAGS = new Set(['TRNTYPE', 'CURDEF', 'CURSYM', 'LANGUAGE', 'SEVERITY', 'ACCTTYPE', 'CODE'])
const ID_TAGS = /^(?:FITID|CORRECTFITID|ACCTID|BANKID|BRANCHID|CHECKNUM|REFNUM|TRNUID|SRVRTID|INTU\..*|FID)$/
/** <?xml version="1.0" ...?> e <?OFX OFXHEADER="200" ...?>, só com os atributos do padrão. */
const XML_HEADER = /<\?(?:xml|OFX)(?:\s+(?:version|encoding|standalone|OFXHEADER|SECURITY|OLDFILEUID|NEWFILEUID)=["'][A-Za-z0-9._-]{1,12}["'])*\s*\?>/gi
const HEADER_KEYS = /^(?:OFXHEADER|DATA|VERSION|SECURITY|ENCODING|CHARSET|COMPRESSION)$/

export function maskOfx(text: string, m: Masker): string {
  const start = text.search(/<OFX>/i)
  const head = start < 0 ? text : text.slice(0, start)
  const body = start < 0 ? '' : text.slice(start)
  const header = head
    .split(/(\r?\n)/)
    .map((line) => {
      const kv = /^([A-Z]+)\s*:\s*([A-Za-z0-9._-]{1,20})\s*$/.exec(line)
      if (kv && HEADER_KEYS.test(kv[1]!)) return line
      if (line.trim() !== '' && line.replace(XML_HEADER, '').trim() === '') return line
      return m.text(line)
    })
    .join('')
  const masked = body.replace(/<(\/?)([^<>]{1,200})>([^<]*)|[^<]+|</g, (all, slash?: string, tag?: string, value?: string) => {
    if (tag === undefined) return m.text(all)
    if (!/^[A-Z][A-Z0-9.]{1,31}$/i.test(tag)) return `<${slash}${m.text(tag)}>${m.text(value!)}`
    return `<${slash}${tag}>${maskOfxValue(tag.toUpperCase(), value!, m)}`
  })
  return header + masked
}

function maskOfxValue(tag: string, raw: string, m: Masker): string {
  const [, before, value, after] = /^(\s*)(.*?)(\s*)$/s.exec(raw) as unknown as [string, string, string, string]
  if (value === '') return raw
  let out: string
  if (FIXED_TAGS.has(tag) && /^[A-Z0-9_]{1,14}$/.test(value)) out = value
  else if (tag.startsWith('DT')) out = m.ofxDate(value)
  else if (tag.endsWith('AMT')) out = /^[\d.,+\-\s]+$/.test(value) ? m.digits(value) : m.text(value)
  else if (ID_TAGS.test(tag)) out = m.id(value)
  else out = m.text(value)
  return before + out + after
}

export const maskCsv = (text: string, m: Masker): string => m.text(text)

/** Um pedaço de texto por linha, com a posição. */
export function maskPdf(pages: PdfPage[], m: Masker): string {
  return pages
    .flatMap((p, i) => [
      `=== pagina ${i + 1} de ${pages.length} | largura ${p.width} altura ${p.height}`,
      ...p.items.map((it) => `y=${it.y} x=${it.x} l=${it.width} a=${it.height} | ${m.text(it.text).replace(/\s/g, ' ')}`)
    ])
    .join('\n')
}

/* ------------------------------------------------------------------ Conferência */

/** Partes do OFX que são do formato e ficam iguais de propósito. */
const FIXED_PARTS = [
  XML_HEADER,
  new RegExp(`<(?:${[...FIXED_TAGS].join('|')})>\\s*[A-Z0-9_]{1,14}(?=\\s*(?:<|$))`, 'gi'),
  /<\/?[A-Z][A-Z0-9.]{1,31}>/gi,
  /^(?:OFXHEADER|DATA|VERSION|SECURITY|ENCODING|CHARSET|COMPRESSION)\s*:.*$/gm
]

function pieces(text: string): Set<string> {
  const s = FIXED_PARTS.reduce((t, re) => t.replace(re, ' '), text)
  const words = (plain(s).match(/\p{L}{6,}/gu) ?? []).filter((w) => !PALAVRAS.has(w) && !MESES.includes(w))
  const numbers = (s.match(/\d{8,}/g) ?? []).filter((n) => !/^(?:19|20)\d{2}[01]\d[0-3]\d/.test(n) && !/^0+$/.test(n))
  return new Set([...words, ...numbers])
}

/** Palavras e números compridos do original que sobraram no disfarçado. */
export function leaks(original: string, masked: string): string[] {
  const before = pieces(original)
  return [...pieces(masked)].filter((p) => before.has(p))
}

/** Descreve o que sobrou sem mostrar: só o tipo, o tamanho e o campo. */
export function describeLeak(piece: string, masked: string): string {
  const tag = [...masked.matchAll(/<([A-Z][A-Z0-9.]{1,31})>([^<]*)/gi)].find((m) => plain(m[2]!).includes(piece))?.[1]
  return `sobrou ${/^\d/.test(piece) ? 'um número' : 'uma palavra'} de ${piece.length} caracteres${tag ? ` no campo ${tag}` : ''}`
}

export class LeakError extends Error {}

/** Disfarça e confere. Se um sorteio coincidir com algo do original, sorteia de novo. */
export function maskSafely(original: string, mask: (m: Masker) => string, m: Masker): { text: string; masker: Masker } {
  let reason = ''
  for (let i = 0; i < 20; i++) {
    const text = mask(m)
    const found = leaks(original, text)
    if (found.length === 0) return { text, masker: m }
    reason = describeLeak(found[0]!, text)
    m = new Masker()
  }
  throw new LeakError(reason)
}
