import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { extractPdfText, PDF_LIMITS, type PdfLibrary } from '@shared/pdf/extractText'
import { parseCsv } from '../src/main/statements/csv'
import { PdfPasswordError, readDocument, type PdfTextReader } from '../src/main/statements/document'
import { parseOfx } from '../src/main/statements/ofx'
import { parseCents } from '../src/main/statements/text'
import { buildPdf } from './pdfBuilder'

const readPdf: PdfTextReader = (bytes, password) => extractPdfText(pdfjs as unknown as PdfLibrary, bytes.slice(), password)
const utf8 = (s: string): Uint8Array => new TextEncoder().encode(s)
const latin1 = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, 'latin1'))
const read = (bytes: Uint8Array, password?: string) => readDocument(bytes, readPdf, password)

const SGML = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
ENCODING:USASCII
CHARSET:1252

<OFX>
<SIGNONMSGSRSV1><SONRS><STATUS><CODE>0<SEVERITY>INFO</STATUS><DTSERVER>20261205<LANGUAGE>POR<FI><ORG>BANCO INVENTADO<FID>999</FI></SONRS></SIGNONMSGSRSV1>
<CREDITCARDMSGSRSV1><CCSTMTTRNRS><TRNUID>1<CCSTMTRS>
<CURDEF>BRL
<CCACCTFROM><ACCTID>abc</CCACCTFROM>
<BANKTRANLIST>
<DTSTART>20261103000000[-3:BRT]
<DTEND>20261203000000[-3:BRT]
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20261110000000[-3:BRT]
<TRNAMT>-1234.50
<FITID>id-1
<MEMO>Padaria do João &amp; Cia - Parcela 2/3
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20261111
<TRNAMT>80
<NAME>
<CHECKNUM>
<MEMO>
<FITID>id-2
</STMTTRN>
</BANKTRANLIST>
<LEDGERBAL><BALAMT>-1154.50<DTASOF>20261203</LEDGERBAL>
</CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1>
</OFX>
`

describe('OFX', () => {
  it('1.x: tags sem fechamento, campos vazios, fuso e acento em Windows-1252', async () => {
    const doc = await read(latin1(SGML))
    expect(doc).toEqual({
      kind: 'ofx',
      statements: [
        {
          target: 'cartao',
          org: 'BANCO INVENTADO',
          fid: '999',
          bankId: null,
          currency: 'BRL',
          start: '2026-11-03',
          end: '2026-12-03',
          balance: { cents: -115_450, date: '2026-12-03' },
          transactions: [
            { type: 'DEBIT', date: '2026-11-10', amountCents: -123_450, id: 'id-1', name: null, memo: 'Padaria do João & Cia - Parcela 2/3' },
            { type: 'CREDIT', date: '2026-11-11', amountCents: 8_000, id: 'id-2', name: null, memo: null }
          ]
        }
      ]
    })
    expect(await read(utf8(SGML))).toEqual(doc)
    expect(await read(utf8(SGML.replace(/\n/g, '\r\n')))).toEqual(doc)
  })

  it('2.x: XML fechado, CDATA, conta corrente e meia-noite GMT no mesmo dia', () => {
    const [st] = parseOfx(`<?xml version="1.0" encoding="UTF-8"?><?OFX OFXHEADER="200" VERSION="211"?>
      <OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>BRL</CURDEF><BANKACCTFROM><BANKID>0999</BANKID></BANKACCTFROM>
      <BANKTRANLIST><STMTTRN><TRNTYPE>OTHER</TRNTYPE><DTPOSTED>20261201000000[0:GMT]</DTPOSTED><TRNAMT>-1.234,56</TRNAMT><MEMO><![CDATA[LOJA <3 & cia]]></MEMO><NAME>A&#66;C</NAME></STMTTRN></BANKTRANLIST>
      </STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`)
    expect(st).toMatchObject({ target: 'conta', bankId: '0999', balance: null })
    expect(st!.transactions[0]).toMatchObject({ date: '2026-12-01', amountCents: -123_456, memo: 'LOJA <3 & cia', name: 'ABC', id: null })
  })

  it('recusa entidades, arquivo cortado, data e valor ilegíveis', () => {
    expect(() => parseOfx('<!DOCTYPE x [<!ENTITY a "b">]><OFX></OFX>')).toThrow(/segurança/)
    expect(() => parseOfx(SGML.slice(0, 700))).toThrow(/incompleto/)
    expect(() => parseOfx(SGML.replace('-1234.50', '1.234'))).toThrow(/o valor da movimentação 1/)
    expect(() => parseOfx(SGML.replace('20261111', '20261341'))).toThrow(/a data da movimentação 2/)
    expect(() => parseOfx('<OFX></OFX>')).toThrow(/não tem extrato/)
  })

  it('arquivo feito para travar é recusado rápido', () => {
    const start = Date.now()
    expect(() => parseOfx(`<OFX>${'<A>'.repeat(300_000)}`)).toThrow()
    expect(() => parseOfx(`<OFX>${'<![CDATA['.repeat(300_000)}`)).toThrow()
    expect(() => parseOfx(`<OFX>${'<A>1'.repeat(500_000)}</OFX>`)).toThrow(/grande demais/)
    expect(Date.now() - start).toBeLessThan(3_000)
  })
})

describe('CSV', () => {
  it('acha separador, aspas e quebras de linha dentro da célula', () => {
    expect(parseCsv('\uFEFFDate,Título,Amount\r\n2026-12-01,"Loja ""A"", filial\n2",10.00\r\n\r\n')).toEqual({
      header: ['date', 'titulo', 'amount'],
      rows: [['2026-12-01', 'Loja "A", filial\n2', '10.00']]
    })
    expect(parseCsv('data;valor\n01/12/2026;-1.234,56').rows).toEqual([['01/12/2026', '-1.234,56']])
  })

  it('recusa linha com coluna a mais, aspas abertas e o que não é tabela', () => {
    expect(() => parseCsv('a,b\n1,2,3')).toThrow(/linha 2/)
    expect(() => parseCsv('a,b\n"1,2')).toThrow(/incompleto/)
    expect(() => parseCsv('só um texto')).toThrow(/não reconhece/)
    expect(() => parseCsv(`a,b\n${'1,2\n'.repeat(20_002)}`)).toThrow(/linhas demais/)
  })
})

describe('Valores', () => {
  it.each([
    ['1.234,56', ',', 123_456],
    ['-1234.5', '.', -123_450],
    ['R$ 10', ',', 1_000],
    ['-R$ 0,05', ',', -5],
    ['12.3400', '.', 1_234],
    ['1.234', '.', null],
    ['12,34', '.', null],
    ['1.23,45', ',', null],
    ['', ',', null],
    ['--1', ',', null],
    ['1e5', '.', null],
    ['99999999999999999', '.', null]
  ] as const)('%s com decimal "%s" → %s', (raw, decimal, cents) => expect(parseCents(raw, decimal)).toBe(cents))
})

describe('PDF', () => {
  const page = [
    { text: 'Extrato inventado (conta)', x: 50, y: 60 },
    { text: 'Descrição', x: 120, y: 90 },
    { text: '-1.234,56', x: 450, y: 90 }
  ]

  it('devolve o texto com a posição a partir do topo', async () => {
    const doc = await read(buildPdf([page, [{ text: 'Segunda página do teste', x: 10, y: 20 }]]))
    if (doc.kind !== 'pdf') throw new Error('não é pdf')
    expect(doc.pages).toHaveLength(2)
    expect(doc.pages[0]).toMatchObject({ width: 595, height: 842 })
    expect(doc.pages[0]!.items.map(({ text, x, y }) => ({ text, x, y }))).toEqual(page)
  })

  it('PDF com senha: pede, recusa a errada e abre com a certa', async () => {
    const bytes = buildPdf([page], { password: '1234' })
    await expect(read(bytes)).rejects.toMatchObject({ name: 'PdfPasswordError', wrong: false })
    await expect(read(bytes, '9999')).rejects.toBeInstanceOf(PdfPasswordError)
    const doc = await read(bytes, '1234')
    expect(doc.kind === 'pdf' && doc.pages[0]!.items[0]!.text).toBe('Extrato inventado (conta)')
  })

  it('recusa PDF sem texto, corrompido e grande demais', async () => {
    await expect(read(buildPdf([[]]))).rejects.toThrow(/imagem/)
    await expect(read(utf8('%PDF-1.4\nlixo'))).rejects.toThrow(/corrompido/)
    await expect(read(buildPdf([page]).slice(0, 200))).rejects.toThrow(/corrompido|imagem/)
    await expect(read(buildPdf(Array.from({ length: 101 }, () => page)))).rejects.toThrow(/grande demais/)
    const small = await extractPdfText(pdfjs as unknown as PdfLibrary, buildPdf([page]), null, { ...PDF_LIMITS, items: 2 })
    expect(small).toEqual({ ok: false, reason: 'grande_demais' })
  })

  it('JavaScript dentro do PDF não roda', async () => {
    await read(buildPdf([page], { script: 'globalThis.invadido = true' }))
    expect((globalThis as Record<string, unknown>)['invadido']).toBeUndefined()
  })
})

describe('Arquivo desconhecido', () => {
  it('recusa vazio, binário, página de internet e arquivo enorme', async () => {
    await expect(read(new Uint8Array())).rejects.toThrow(/vazio/)
    await expect(read(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0]))).rejects.toThrow(/não é um extrato/)
    await expect(read(utf8('<html><body>Entre na sua conta</body></html>'))).rejects.toThrow(/não reconhece/)
    await expect(read(new Uint8Array(20 * 1024 * 1024 + 1))).rejects.toThrow(/20 MB/)
  })
})
