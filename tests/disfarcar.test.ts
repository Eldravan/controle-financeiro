import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { describeLeak, leaks, maskCsv, Masker, maskOfx, maskSafely } from '../scripts/disfarcar/mascara.ts'
import { parseOfx } from '../src/main/statements/ofx'
import { buildPdf } from './pdfBuilder'

const run = promisify(execFile)
const CLI = resolve('scripts/disfarcar/cli.ts')

const OFX = `OFXHEADER:100
CHARSET:1252
NEWFILEUID:segredo77

<OFX><SIGNONMSGSRSV1><SONRS><FI><ORG>NUBANK<FID>260</FI></SONRS></SIGNONMSGSRSV1><CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><CURDEF>BRL
<CCACCTFROM><ACCTID>5f1e-aaaa-Zé</CCACCTFROM><BANKTRANLIST><DTSTART>20261103000000[-3:BRT]
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261110000000[-3:BRT]<TRNAMT>-1234.50<FITID>64ab-9e-de-a<MEMO>Quitanda Zulmira - Parcela 2/3</STMTTRN>
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261112000000[-3:BRT]<TRNAMT>-7.90<FITID>64ab-9f<MEMO>Quitanda Zulmira</STMTTRN>
</BANKTRANLIST></CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>`

describe('Disfarce', () => {
  it('OFX: troca lojas, valores, datas e códigos, e continua sendo um OFX igual no desenho', () => {
    const out = maskOfx(OFX, new Masker())
    for (const secret of ['Quitanda', 'Zulmira', '1234.50', '64ab-9', '5f1e-aaaa', 'segredo77', '20261110', '<FID>260<', '-7.90']) expect(out, secret).not.toContain(secret)
    expect(out).toContain('NUBANK')
    expect(out).toContain('- Parcela 2/3')
    expect(out).toContain('[-3:BRT]')
    expect(out).toHaveLength(OFX.length)
    const [before] = parseOfx(OFX)
    const [after] = parseOfx(out)
    expect(after!.transactions).toHaveLength(2)
    const days = (s: typeof before) => (Date.parse(s!.transactions[1]!.date) - Date.parse(s!.transactions[0]!.date)) / 86_400_000
    expect(days(after)).toBe(days(before))
    expect(after!.transactions.map((t) => Math.sign(t.amountCents))).toEqual([-1, -1])
    // A mesma loja vira sempre o mesmo falso.
    expect(after!.transactions[0]!.memo!.startsWith(after!.transactions[1]!.memo!)).toBe(true)
  })

  it('os cabeçalhos do formato, em 1.x e 2.x, não são confundidos com vazamento', () => {
    const xml = OFX.replace(/^[\s\S]*?(?=<OFX>)/, '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n<?OFX OFXHEADER="200" VERSION="211" SECURITY="NONE" OLDFILEUID="NONE" NEWFILEUID="NONE"?>\n')
      .replace('<SONRS>', '<SONRS><STATUS><CODE>0</CODE><SEVERITY>SUCCESS</SEVERITY></STATUS>')
      .replaceAll('DEBIT', 'DIRECTDEBIT')
    for (const text of [xml, OFX, xml.replace('?>\n<?OFX', '?><?OFX'), xml.replaceAll('\n', '\r\n')]) {
      const out = maskSafely(text, (m) => maskOfx(text, m), new Masker()).text
      expect(out).not.toContain('Zulmira')
      expect(parseOfx(out)[0]!.transactions).toHaveLength(2)
    }
  })

  it('texto livre: nome, CPF, e-mail, telefone, cartão, endereço e símbolos estranhos', () => {
    const line = 'Olá, Belarmina Xisto · CPF 123.456.789-09 · bela@xisto.com · (11) 98765-4321 · 5555 4444 3333 2222 · Rua Ypê, 77 · \uE001\uE002'
    const out = new Masker().text(line)
    for (const secret of ['Belarmina', 'Xisto', 'xisto', 'bela@', '123.456.789', '98765-4321', '5555 4444', 'Rua Ypê', '\uE001']) expect(out, secret).not.toContain(secret)
    expect(out).toContain('CPF')
    expect(out).toHaveLength(line.length)
  })

  it('datas e valores ficam com o mesmo formato', () => {
    const m = new Masker()
    expect(m.text('05/12/2026')).toMatch(/^\d{2}\/\d{2}\/\d{4}$/)
    expect(m.text('05/12/2026')).not.toBe('05/12/2026')
    expect(m.text('-1.234,56')).toMatch(/^-\d\.\d{3},\d{2}$/)
    expect(m.text('SALDO 0,00')).toBe('SALDO 0,00')
    expect(m.text('dezembro')).not.toBe('dezembro')
    expect(maskCsv('date,title,amount\n2026-12-05,Zulmira,10.55', m)).toMatch(/^date,title,amount\n\d{4}-\d{2}-\d{2},[A-Z][a-z]{6},\d{2}\.\d{2}$/)
  })

  it('a conferência percebe se algo do original sobrar', () => {
    expect(leaks('Quitanda Zulmira', 'xx ZULMIRA')).toEqual(['zulmira'])
    expect(leaks('conta 1234567890', 'nn 1234567890')).toEqual(['1234567890'])
    expect(leaks('Extrato da conta', 'Extrato da conta')).toEqual([])
    expect(describeLeak('zulmira', '<MEMO>ZULMIRA')).toBe('sobrou uma palavra de 7 caracteres no campo MEMO')
  })

  it('o programa grava só o disfarçado e não mostra nada na tela', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cf-disfarce-'))
    try {
      writeFileSync(join(dir, 'Belarmina.ofx'), OFX)
      writeFileSync(join(dir, 'b.csv'), 'date,title,amount\n2026-12-05,Zulmira,10.55')
      writeFileSync(join(dir, 'c.pdf'), buildPdf([[{ text: 'Extrato de Belarmina Xisto', x: 50, y: 60 }, { text: '1.234,56', x: 400, y: 60 }]]))
      writeFileSync(join(dir, 'd.pdf'), buildPdf([[{ text: 'Extrato de Belarmina Xisto', x: 50, y: 60 }]], { password: 'x' }))
      mkdirSync(join(dir, 'Pasta da Belarmina'))
      writeFileSync(join(dir, 'Pasta da Belarmina', 'e.pdf'), 'Belarmina')
      const { stdout, stderr } = await run(process.execPath, [CLI, dir]).catch((e: { stdout: string; stderr: string }) => e)
      expect(stdout.trim().split(/\r?\n/).slice(0, 5)).toEqual([
        'pronto: ofx-1.txt',
        'pronto: csv-1.txt',
        'pronto: pdf-1.txt',
        'não deu: pdf-2.txt (o PDF tem senha)',
        'não deu: pdf-3.txt (o PDF não abre)'
      ])
      const saved = readdirSync(join(dir, 'disfarcados')).sort()
      expect(saved).toEqual(['csv-1.txt', 'ofx-1.txt', 'pdf-1.txt'])
      const all = [stdout, stderr, ...saved.map((f) => readFileSync(join(dir, 'disfarcados', f), 'utf8'))].join('\n')
      for (const secret of ['Belarmina', 'Xisto', 'Zulmira', '1.234,56', '10.55']) expect(all, secret).not.toContain(secret)
      expect(readFileSync(join(dir, 'disfarcados', 'pdf-1.txt'), 'utf8')).toMatch(/y=60 x=50 .*\| Extrato de [A-Z][a-z]{8} [A-Z][a-z]{4}/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 30_000)

  it('recusa arquivos dentro do projeto', async () => {
    const e = (await run(process.execPath, [CLI, resolve('tests')]).catch((x: unknown) => x)) as { stdout: string }
    expect(e.stdout).toMatch(/dentro da pasta do projeto/)
  })
})
