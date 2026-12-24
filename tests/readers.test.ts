import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs'
import { describe, expect, it } from 'vitest'
import { extractPdfText, type PdfLibrary } from '@shared/pdf/extractText'
import type { RowType, StatementAnalysis, StatementRow } from '@shared/schemas/statement'
import { readDocument } from '../src/main/statements/document'
import { parseStatement } from '../src/main/statements/readers'
import { account, setup } from './fixtures'
import { buildPdf, type PdfText } from './pdfBuilder'

const load = async (bytes: Uint8Array | string) =>
  parseStatement(
    await readDocument(typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes, (b, p) => extractPdfText(pdfjs as unknown as PdfLibrary, b.slice(), p))
  )

/* ------------------------------------------------------------------ Nubank */

type T = [date: string, amount: string, memo: string, id?: string]
const ofx = (list: T[], o: { start?: string; end?: string; balance?: string; org?: string } = {}): string => `OFXHEADER:100
DATA:OFXSGML
<OFX><SIGNONMSGSRSV1><SONRS><FI><ORG>${o.org ?? 'NU PAGAMENTOS S.A.'}</ORG><FID>1</FID></FI></SONRS></SIGNONMSGSRSV1>
<CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS><CURDEF>BRL</CURDEF><BANKTRANLIST><DTSTART>${o.start ?? '20261103'}000000[-3:BRT]</DTSTART><DTEND>${o.end ?? '20261203'}000000[-3:BRT]</DTEND>
${list
  .map(([d, a, m, id], i) => `<STMTTRN><TRNTYPE>${a.startsWith('-') ? 'DEBIT' : 'CREDIT'}</TRNTYPE><DTPOSTED>${d}000000[-3:BRT]</DTPOSTED><TRNAMT>${a}</TRNAMT><FITID>${id ?? `f${i}`}</FITID><MEMO>${m}</MEMO></STMTTRN>`)
  .join('\n')}
</BANKTRANLIST>${o.balance ? `<LEDGERBAL><BALAMT>${o.balance}</BALAMT><DTASOF>${o.end ?? '20261203'}</DTASOF></LEDGERBAL>` : ''}</CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1></OFX>`

const FATURA: T[] = [
  ['20261120', '-100.00', 'Loja Azul - Parcela 1/3', 'p1'],
  ['20261118', '-2.10', 'IOF de "Netflix"', 'n1'],
  ['20261118', '-60.00', 'Netflix', 'n1'],
  ['20261110', '15.00', 'Lanche Inventado', 'r1'],
  ['20261110', '-50.00', 'Lanche Inventado', 'r1'],
  ['20261103', '-33.33', 'Loja Verde - Parcela 5/10', 'p2'],
  ['20261103', '777.00', 'Pagamento recebido', 'pg']
]

describe('Nubank: fatura em OFX', () => {
  it('reconhece compra, parcela, IOF, estorno e pagamento anterior', async () => {
    const st = await load(ofx(FATURA, { balance: '-230.43' }))
    expect(st).toMatchObject({ reader: 'nubank-cartao', target: 'cartao', periodStart: '2026-11-03', closingDate: '2026-12-03', invoiceMonth: null, check: { status: 'confere' } })
    expect(st.lines.map((l) => [l.amountCents, l.hint, l.installment?.number ?? null])).toEqual([
      [-10_000, null, 1],
      [-210, 'encargo', null],
      [-6_000, null, null],
      [1_500, null, null],
      [-5_000, null, null],
      [-3_333, null, 5],
      [77_700, 'pagamento_recebido', null]
    ])
  })

  it('confere também quando o saldo já desconta o que foi pago antes de fechar', async () => {
    const early: T[] = [...FATURA, ['20261125', '230.43', 'Pagamento recebido', 'pg2']]
    expect((await load(ofx(early, { balance: '0.00' }))).check).toEqual({ status: 'confere' })
    expect((await load(ofx(FATURA, { balance: '-230.44' }))).check).toEqual({ status: 'confere', roundingCents: 1 })
    expect((await load(ofx(FATURA, { balance: '-230.45' }))).check).toEqual({ status: 'nao_confere', expectedCents: 23_045, readCents: 23_043 })
    expect((await load(ofx(FATURA))).check).toEqual({ status: 'sem_total' })
  })

  it('CSV: lê pelo cabeçalho, com o sinal ao contrário', async () => {
    const st = await load('amount,date,title\n100.00,2026-11-20,Loja Azul - Parcela 1/3\n-15.00,2026-11-10,Lanche Inventado\n-777.00,2026-11-03,Pagamento recebido')
    expect(st).toMatchObject({ target: 'cartao', closingDate: null, check: { status: 'sem_total' } })
    expect(st.lines.map((l) => [l.amountCents, l.hint])).toEqual([[-10_000, null], [1_500, null], [77_700, 'pagamento_recebido']])
    await expect(load('date,title,amount\n2026-13-01,X,1.00')).rejects.toThrow(/a data da linha 2/)
    await expect(load('date,title,amount\n2026-12-01,X,1,00')).rejects.toThrow(/linha 2/)
  })

  it('outro banco e outro formato são recusados com a lista do que o app lê', async () => {
    await expect(load(ofx(FATURA, { org: 'BANCO INVENTADO' }))).rejects.toThrow(/não conhece esse formato.*Nubank.*Itaú/)
    await expect(load('nome,idade\nA,1')).rejects.toThrow(/não conhece/)
    await expect(load(buildPdf([[{ text: 'Qualquer outro documento', x: 10, y: 10 }]]))).rejects.toThrow(/não conhece/)
  })
})

function ready() {
  const s = setup()
  const conta = s.accounts.create(account({ name: 'Itaú', initialBalanceCents: 100_000, initialBalanceDate: '2026-11-30' }))
  const card = s.cards.create({ name: 'Roxinho', limitCents: 2_000_000, closingDay: 3, dueDay: 10, color: '#8b5cf6' })
  const accept = (a: StatementAnalysis, o: { acceptMismatch?: boolean; typedTotalCents?: number } = {}) =>
    s.statements.import({
      token: a.token,
      ...o,
      rows: a.rows
        .filter((r: StatementRow) => r.status === 'novo')
        .map((r) => ({
          id: r.id,
          type: r.type as RowType,
          categoryId: r.type === 'ajustar_parcela' ? null : (r.suggestion?.categoryId ?? s.categoryId(r.type === 'receita' ? 'Outras receitas' : 'Outros')),
          invoiceId: r.invoiceId,
          pendingId: r.pendingId
        }))
    })
  const fatura = async (list: T[], o: Parameters<typeof ofx>[1] = {}) => s.statements.analyze(await load(ofx(list, o)), 'f.ofx', { cardId: card.id })
  return { s, conta, card, accept, fatura }
}

describe('Fatura do Nubank no app', () => {
  it('acha o mês pelo fechamento, e o total da fatura bate com o do banco', async () => {
    const { s, card, accept, fatura } = ready()
    const a = await fatura(FATURA, { balance: '-230.43' })
    expect(a).toMatchObject({ invoiceMonth: '2026-12', invoiceMonthGuessed: true, invoiceOpen: false, linesCents: 23_043 })
    expect(a.rows[1]!.suggestion).toMatchObject({ categoryId: s.categoryId('Impostos e taxas') })
    accept(a)
    expect(s.cards.listInvoices(card.id).find((i) => i.referenceMonth === '2026-12')).toMatchObject({ totalCents: 23_043 })
  })

  it('a parcela seguinte é a mesma compra pelo identificador, e os centavos são corrigidos', async () => {
    const { s, card, accept, fatura } = ready()
    accept(await fatura([['20261120', '-33.40', 'Loja Azul - Parcela 1/6', 'p1']], { balance: '-33.40' }))
    const next = await fatura([['20261203', '-33.32', 'LOJA AZUL LTDA - Parcela 2/6', 'p1']], { start: '20261203', end: '20270103', balance: '-33.32' })
    // Oito centavos: mais do que a tolerância de uma compra em 6x.
    expect(next.rows[0]!.status).toBe('parcela_existente')
    const fix = await fatura([['20261203', '-33.36', 'LOJA AZUL LTDA - Parcela 2/6', 'p1']], { start: '20261203', end: '20270103', balance: '-33.36' })
    expect(fix.rows[0]).toMatchObject({ status: 'novo', type: 'ajustar_parcela' })
    const { batchId } = accept(fix)
    const totals = () => s.cards.listInvoices(card.id).map((i) => i.totalCents)
    expect(totals()).toEqual([3_340, 3_336, 3_336, 3_336, 3_336, 3_336])
    expect(s.cards.listPurchases(card.id)).toEqual([expect.objectContaining({ totalCents: 3_340 + 5 * 3_336 })])
    expect((await fatura([['20270103', '-33.36', 'Loja Azul - Parcela 3/6', 'p1']], { start: '20270103', end: '20270203', balance: '-33.36' })).rows[0]!.status).toBe('parcela_existente')
    s.statements.undo(batchId)
    expect(totals()).toEqual([3_340, 3_340, 3_340, 3_340, 3_340, 3_340])
  })

  it('soma que não bate só entra com confirmação extra ou com o total digitado', async () => {
    const { accept, fatura } = ready()
    const wrong = await fatura(FATURA, { balance: '-999.99' })
    expect(() => accept(wrong)).toThrow(/não foi conferida/)
    expect(accept(wrong, { acceptMismatch: true }).created).toBe(6)
    const typed = ready()
    const b = await typed.fatura(FATURA)
    expect(() => typed.accept(b, { typedTotalCents: 23_000 })).toThrow(/não foi conferida/)
    expect(typed.accept(b, { typedTotalCents: 23_043 }).created).toBe(6)
  })
})

/* ------------------------------------------------------------------ Itaú */

const WIDTH: Record<string, number> = { '.': 2.78, ',': 2.78, '-': 3.33, V: 6.67, S: 6.67, a: 5.56, l: 2.22, o: 5.56, d: 5.56, r: 3.33, ' ': 2.78, '(': 3.33, ')': 3.33, R: 7.22, $: 5.56 }
const width = (t: string): number => [...t].reduce((s, c) => s + (WIDTH[c] ?? 5.56), 0)
const right = (text: string, edge: number, y: number): PdfText => ({ text, x: edge - width(text), y })

type R = [date: string, type: string, description: string, amount: string] | [date: string, balance: string]
/** Extrato inventado, no mesmo desenho: data mais nova primeiro e saldo de cada dia. */
function itau(rows: R[], o: { perPage?: number; tail?: PdfText[] } = {}): Uint8Array {
  const pages: PdfText[][] = []
  const perPage = o.perPage ?? 100
  for (let p = 0; p * perPage < rows.length; p++) {
    const top = p === 0 ? 300 : 58
    const page: PdfText[] =
      p === 0
        ? [
            { text: 'BELTRANA INVENTADA', x: 400, y: 47 },
            { text: 'CPF: 000.000.000-00', x: 340, y: 62 },
            { text: 'Extrato conta corrente', x: 40, y: 200 },
            { text: 'Período de visualização: 30/11/2026 até 10/12/2026', x: 40, y: 230 },
            { text: 'Lançamentos', x: 40, y: 260 }
          ]
        : []
    page.push({ text: 'Data', x: 40, y: top }, { text: 'Lançamentos', x: 100, y: top }, { text: 'Descrição', x: 256, y: top }, right('Valor (R$)', 466, top), right('Saldo (R$)', 552, top))
    let y = top + 27
    for (const r of rows.slice(p * perPage, (p + 1) * perPage)) {
      page.push({ text: r[0], x: 40, y })
      if (r.length === 2) page.push(right(r[1], 552, y + 0.75))
      else {
        r[1].split('|').forEach((t, i) => page.push({ text: t, x: 100, y: y + 1.5 + i * 15.75 }))
        r[2].split('|').forEach((t, i) => page.push({ text: t, x: 256, y: y + 1.5 + i * 15.75 }))
        page.push(right(r[3], 466, y + 0.75))
      }
      y += 26 + (r.length === 4 && (r[1] + r[2]).includes('|') ? 15.75 : 0)
    }
    if ((p + 1) * perPage >= rows.length) {
      page.push({ text: 'Composição do saldo', x: 40, y: y + 30 }, { text: 'saldo disponível', x: 40, y: y + 60 }, right('R$ 3,47', 552, y + 60), { text: 'www.itau.com.br', x: 40, y: y + 90 }, ...(o.tail ?? []))
    }
    pages.push(page)
  }
  return buildPdf(pages)
}

const EXTRATO: R[] = [
  ['10/12/2026', '1.170,50'],
  ['10/12/2026', 'PAGAMENTO DE PIX QR|CODE', 'NU PAGAMENTOS S/A', '-230,43'],
  ['10/12/2026', 'COMPRA DÉBITO', 'DROGASIL 12', '-20,00'],
  ['07/12/2026', '1.420,93'],
  ['07/12/2026', 'SALÁRIO', 'EMPRESA INVENTADA|LTDA', '2.500,00'],
  // Lançamento de outra data dentro do mesmo saldo: acontece perto de fim de semana.
  ['05/12/2026', 'PIX ENVIADO', 'BELTRANA INVENTADA', '-79,07'],
  ['04/12/2026', '-1.000,00'],
  ['04/12/2026', 'SAÍDA', 'APLICACAO CDB', '-2.001,00'],
  ['03/12/2026', 'RENDIMENTOS', 'REND PAGO APLIC AUT|MAIS', '1,00'],
  ['30/11/2026', '1.000,00']
]

describe('Itaú: extrato em PDF', () => {
  it('lê valores, sinais, textos em duas linhas e confere os saldos', async () => {
    for (const perPage of [100, 4]) {
      const st = await load(itau(EXTRATO, { perPage }))
      expect(st).toMatchObject({
        reader: 'itau-conta',
        target: 'conta',
        periodStart: '2026-11-30',
        periodEnd: '2026-12-10',
        check: { status: 'confere' },
        closingBalance: { date: '2026-12-10', cents: 117_050 }
      })
      expect(st.lines.map((l) => [l.date, l.title, l.amountCents, l.hint])).toEqual([
        ['2026-12-10', 'NU PAGAMENTOS S/A', -23_043, 'pagamento_fatura'],
        ['2026-12-10', 'DROGASIL 12', -2_000, null],
        ['2026-12-07', 'EMPRESA INVENTADA LTDA', 250_000, null],
        ['2026-12-05', 'BELTRANA INVENTADA', -7_907, 'transferencia_propria'],
        ['2026-12-04', 'APLICACAO CDB', -200_100, 'aplicacao'],
        ['2026-12-03', 'REND PAGO APLIC AUT MAIS', 100, null]
      ])
      expect(st.lines[0]!.description).toBe('PAGAMENTO DE PIX QR CODE NU PAGAMENTOS S/A')
    }
  })

  it('avisa quando os saldos não batem', async () => {
    const wrong = EXTRATO.map((r) => (r[2] === 'DROGASIL 12' ? ([r[0], r[1], r[2], '-21,00'] as R) : r))
    expect((await load(itau(wrong))).check).toEqual({ status: 'nao_confere', expectedCents: 117_050, readCents: 116_950 })
  })

  it('desenho diferente é recusado, sem chutar', async () => {
    await expect(load(itau([['10/12/2026', '1,00'], ['10/12/2026', 'COMPRA', 'X', 'abc'], ['09/12/2026', '1,00']]))).rejects.toThrow(/desenho deste extrato.*10\/12\/2026/)
    await expect(load(itau([['10/12/2026', '1,00'], ['09/12/2026', '1,00']]))).rejects.toThrow(/nenhuma movimentação/)
  })

  it('no app: a compra do cartão conta uma vez só, mesmo com o pagamento no extrato', async () => {
    const { s, conta, card, accept, fatura } = ready()
    const st = await load(itau(EXTRATO))
    const analyze = () => s.statements.analyze(st, 'e.pdf', { accountId: conta.id })
    const before = analyze()
    expect(before.rows[0]).toMatchObject({ status: 'bloqueado', type: 'pagamento_fatura', types: ['pagamento_fatura', 'transferencia'] })

    accept(await fatura(FATURA, { balance: '-230.43' }))
    const a = analyze()
    expect(a.rows.map((r) => [r.type, r.status])).toEqual([
      ['pagamento_fatura', 'novo'],
      ['despesa', 'novo'],
      ['receita', 'novo'],
      ['transferencia', 'novo'],
      ['investimento', 'novo'],
      ['receita', 'novo']
    ])
    expect(a.rows[1]!.suggestion).toMatchObject({ categoryId: s.categoryId('Farmácia') })
    expect(a.rows[2]!.suggestion).toMatchObject({ categoryId: s.categoryId('Salário') })
    expect(a.rows[5]!.suggestion).toMatchObject({ categoryId: s.categoryId('Rendimentos') })
    const carteira = s.accounts.create(account({ name: 'Outra', initialBalanceDate: '2026-11-30' }))
    const cdb = s.investments.create({ name: 'CDB', type: 'cdb', applicationDate: '2026-11-30' })
    s.statements.import({
      token: analyze().token,
      rows: a.rows.map((r) => ({ id: r.id, type: r.type as RowType, categoryId: r.suggestion?.categoryId, invoiceId: r.invoiceId, otherAccountId: carteira.id, investmentId: cdb.id }))
    })
    expect(s.accounts.get(conta.id).balanceCents).toBe(117_050)
    expect(s.cards.listInvoices(card.id)[0]).toMatchObject({ remainingCents: 0 })
    expect(s.movements.summary({ start: '2026-12-01', end: '2026-12-31' }).expenseCents).toBe(23_043 + 2_000)
    expect(analyze().rows.every((r) => r.status === 'ja_importado')).toBe(true)
  })

  it('o centavo que o banco arredonda não trava o pagamento nem passa para a fatura seguinte', async () => {
    const { s, conta, card } = ready()
    for (const date of ['2026-11-20', '2026-12-05'])
      s.cards.createPurchase({ cardId: card.id, description: 'X', totalCents: 30_000, categoryId: s.categoryId('Outros'), purchaseDate: date, installmentCount: 1 })
    const [dec, jan] = s.cards.listInvoices(card.id)
    // Dois pagamentos da mesma fatura, somando 1 centavo a mais.
    const st = await load(
      itau([
        ['09/12/2026', '199,99'],
        ['09/12/2026', 'PIX ENVIADO', 'NU PAGAMENTOS S/A', '-50,01'],
        ['05/12/2026', 'PIX ENVIADO', 'NU PAGAMENTOS S/A', '-250,00'],
        ['30/11/2026', '500,00']
      ])
    )
    const a = s.statements.analyze(st, 'e', { accountId: conta.id })
    expect(a.rows.map((r) => [r.status, r.invoiceId])).toEqual([['novo', dec!.id], ['novo', dec!.id]])
    s.statements.import({ token: a.token, rows: a.rows.map((r) => ({ id: r.id, type: 'pagamento_fatura' as const, invoiceId: r.invoiceId })) })
    expect(s.cards.listInvoices(card.id)).toEqual([
      expect.objectContaining({ paidCents: 30_001, remainingCents: 0 }),
      expect.objectContaining({ totalCents: 30_000, carriedCents: 0, remainingCents: 30_000 })
    ])
    expect(s.patrimony.current().cardsCents).toBe(30_000)
    expect(() => s.cards.payInvoice({ invoiceId: jan!.id, accountId: conta.id, amountCents: 30_002, date: '2026-12-09' })).toThrow(/maior que o restante/)
  })

  it('dois pagamentos vão para as faturas certas, mesmo com o extrato do mais novo para o mais velho', async () => {
    const { s, conta, card } = ready()
    for (const [date, cents] of [['2026-11-20', 30_000], ['2026-12-05', 40_000]] as const)
      s.cards.createPurchase({ cardId: card.id, description: 'X', totalCents: cents, categoryId: s.categoryId('Outros'), purchaseDate: date, installmentCount: 1 })
    const [dec, jan] = s.cards.listInvoices(card.id)
    const st = await load(
      itau([
        ['09/12/2026', '100,00'],
        ['09/12/2026', 'PIX ENVIADO', 'NU PAGAMENTOS S/A', '-100,00'],
        ['05/12/2026', 'PIX ENVIADO', 'NU PAGAMENTOS S/A', '-300,00'],
        ['30/11/2026', '500,00']
      ])
    )
    expect(s.statements.analyze(st, 'e', { accountId: conta.id }).rows.map((r) => r.invoiceId)).toEqual([jan!.id, dec!.id])
  })
})
