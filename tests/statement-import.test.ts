import { describe, expect, it } from 'vitest'
import type { RowType, StatementAnalysis, StatementRow } from '@shared/schemas/statement'
import type { ParsedStatement, StatementLine } from '../src/main/statements/types'
import { account, expense, setup } from './fixtures'

type L = Partial<StatementLine> & { date: string; amountCents: number; description: string }
const statement = (target: 'conta' | 'cartao', lines: L[], o: Partial<ParsedStatement> = {}): ParsedStatement => ({
  reader: 'teste',
  label: 'Banco inventado',
  target,
  currency: 'BRL',
  periodStart: null,
  periodEnd: null,
  invoiceMonth: null,
  closingDate: null,
  check: { status: 'confere' },
  closingBalance: null,
  lines: lines.map((l, i) => ({ id: `l${i}`, title: null, externalId: null, installment: null, hint: null, ...l })),
  ...o
})

function ready() {
  const s = setup()
  const conta = s.accounts.create(account({ name: 'Itaú', initialBalanceCents: 1_000_000, initialBalanceDate: '2026-10-01' }))
  const card = s.cards.create({ name: 'Roxinho', limitCents: 2_000_000, closingDay: 3, dueDay: 10, color: '#8b5cf6' })
  const outros = s.categoryId('Outros')
  const receitas = s.categoryId('Outras receitas')

  /** Confirma as linhas novas, com a categoria sugerida ou "Outros". */
  const accept = (a: StatementAnalysis, pick: (r: StatementRow) => boolean = (r) => r.status === 'novo', extra: Record<string, unknown> = {}) =>
    s.statements.import({
      token: a.token,
      rows: a.rows.filter(pick).map((r) => ({
        id: r.id,
        type: r.type as RowType,
        categoryId: r.suggestion?.categoryId ?? (r.type === 'receita' ? receitas : outros),
        invoiceId: r.invoiceId,
        pendingId: r.pendingId,
        ...extra
      }))
    })
  const analyzeCard = (month: string, lines: L[]) => s.statements.analyze(statement('cartao', lines), 'fatura.ofx', { cardId: card.id, invoiceMonth: month })
  const analyzeAccount = (lines: L[], o: Partial<ParsedStatement> = {}) =>
    s.statements.analyze(statement('conta', lines, o), 'extrato.pdf', { accountId: conta.id })
  const status = (a: StatementAnalysis) => a.rows.map((r) => r.status)
  return { s, conta, card, outros, accept, analyzeCard, analyzeAccount, status }
}

const tv = (n: number, o: Partial<L> = {}): L => ({
  date: '2026-08-20',
  description: `TV Loja Boa - Parcela ${n}/10`,
  amountCents: -10_000,
  installment: { number: n, count: 10 },
  ...o
})

describe('Fatura: parcelas em meses seguidos', () => {
  it('5/10 vira compra em 10x com 4 pagas e 6/10 não é lançada de novo', () => {
    const { s, card, accept, analyzeCard, status } = ready()
    accept(analyzeCard('2026-12', [tv(5)]))
    const [p] = s.cards.listPurchases(card.id)
    expect(p).toMatchObject({ description: 'TV Loja Boa', totalCents: 100_000, installmentCount: 10, paidInstallmentsBefore: 4, firstInvoiceMonth: '2026-12' })
    const next = analyzeCard('2027-01', [tv(6)])
    expect(status(next)).toEqual(['parcela_existente'])
    expect(() => accept(next, () => true)).toThrow(/não pode ser importada/)
    expect(s.cards.listPurchases(card.id)).toHaveLength(1)
  })

  it('a fatura mais antiga importada depois da nova também não duplica', () => {
    const { accept, analyzeCard, status } = ready()
    accept(analyzeCard('2027-01', [tv(6)]))
    expect(status(analyzeCard('2026-12', [tv(5)]))).toEqual(['parcela_existente'])
  })

  it('aceita diferença de centavos na divisão do total', () => {
    const { s, card, analyzeCard, status } = ready()
    s.cards.createPurchase({ cardId: card.id, description: 'Loja Boa', totalCents: 10_000, categoryId: s.categoryId('Lazer'), purchaseDate: '2026-11-20', installmentCount: 3 })
    const line = (n: number, cents: number): L => ({ date: '2026-11-20', description: `LOJA BOA ${n}/3`, amountCents: -cents, installment: { number: n, count: 3 } })
    expect(status(analyzeCard('2026-12', [line(1, 3_334)]))).toEqual(['parcela_existente'])
    expect(status(analyzeCard('2027-01', [line(2, 3_333)]))).toEqual(['parcela_existente'])
    expect(status(analyzeCard('2027-01', [line(2, 3_400)]))).toEqual(['novo'])
  })

  it('duas compras parceladas iguais no mesmo mês são contadas separadas', () => {
    const { s, card, accept, analyzeCard, status } = ready()
    accept(analyzeCard('2026-12', [tv(5), tv(5)]))
    expect(s.cards.listPurchases(card.id)).toHaveLength(2)
    expect(status(analyzeCard('2027-01', [tv(6), tv(6), tv(6)]))).toEqual(['parcela_existente', 'parcela_existente', 'novo'])
  })

  it('parcelada digitada à mão com outro nome vem desmarcada', () => {
    const { s, card, analyzeCard, status } = ready()
    s.cards.createPurchase({ cardId: card.id, description: 'Televisão da sala', totalCents: 100_000, categoryId: s.categoryId('Tecnologia'), purchaseDate: '2026-08-20', installmentCount: 10, paidInstallmentsBefore: 4, firstInvoiceMonth: '2026-12' })
    expect(status(analyzeCard('2026-12', [tv(5)]))).toEqual(['possivel_repetido'])
  })
})

describe('Fatura: repetidos e conferência', () => {
  const lines: L[] = [
    { date: '2026-12-05', description: 'CAFE AZUL', amountCents: -500, externalId: 'a1' },
    { date: '2026-12-05', description: 'CAFE AZUL', amountCents: -500, externalId: 'a2' },
    { date: '2026-12-06', description: 'NETFLIX.COM', amountCents: -4_000, externalId: 'a3' },
    { date: '2026-12-08', description: 'Estorno CAFE AZUL', amountCents: 500, externalId: 'a4' },
    { date: '2026-12-02', description: 'Pagamento recebido', amountCents: 90_000, externalId: 'a5', hint: 'pagamento_recebido' }
  ]

  it('importa compras e estorno, ignora o pagamento anterior e soma certo', () => {
    const { s, card, accept, analyzeCard, status } = ready()
    const a = analyzeCard('2027-01', lines)
    expect(status(a)).toEqual(['novo', 'novo', 'novo', 'novo', 'ignorado'])
    expect(a).toMatchObject({ linesCents: 4_500, invoiceOpen: true, invoiceMonth: '2027-01' })
    accept(a)
    expect(s.cards.listInvoices(card.id)).toEqual([expect.objectContaining({ referenceMonth: '2027-01', totalCents: 4_500, purchasesCents: 5_000, creditsCents: 500 })])
  })

  it('o mesmo arquivo de novo não cria nada, nem em outro formato sem identificador', () => {
    const { accept, analyzeCard, status } = ready()
    accept(analyzeCard('2027-01', lines))
    const again = ['ja_importado', 'ja_importado', 'ja_importado', 'ja_importado', 'ignorado']
    expect(status(analyzeCard('2027-01', lines))).toEqual(again)
    const csv = lines.map((l) => ({ ...l, externalId: null }))
    expect(status(analyzeCard('2027-01', csv))).toEqual(again)
    expect(status(analyzeCard('2027-02', lines))).toEqual(again)
    const otherText = csv.map((l) => ({ ...l, description: `${l.description} XX` }))
    const other = analyzeCard('2027-01', otherText)
    expect(status(other)).toEqual(['possivel_repetido', 'possivel_repetido', 'possivel_repetido', 'possivel_repetido', 'ignorado'])
    expect(other.missing).toEqual([])
  })

  it('fatura que ainda não tinha fechado: só entra o que é novo e avisa o que sumiu', () => {
    const { accept, analyzeCard, status } = ready()
    accept(analyzeCard('2027-01', lines))
    const later = analyzeCard('2027-01', [
      lines[0]!,
      lines[1]!,
      { date: '2026-12-05', description: 'CAFE AZUL', amountCents: -500, externalId: 'b9' },
      { date: '2026-12-06', description: 'NETFLIX.COM', amountCents: -4_500, externalId: 'a3' }
    ])
    // O estorno e a Netflix pelo valor antigo não vieram mais.
    expect(later.missing.map((m) => m.amountCents).sort((a, b) => a - b)).toEqual([-4_000, 500])
    expect(status(later)).toEqual(['ja_importado', 'ja_importado', 'novo', 'novo'])
  })

  it('compra digitada à mão com data próxima vem desmarcada, mas pode ser incluída', () => {
    const { s, card, accept, analyzeCard, status } = ready()
    const buy = () => s.cards.createPurchase({ cardId: card.id, description: 'Café', totalCents: 500, categoryId: s.categoryId('Lanchonete'), purchaseDate: '2026-12-07', installmentCount: 1 })
    buy()
    const a = analyzeCard('2027-01', lines.slice(0, 2))
    expect(status(a)).toEqual(['possivel_repetido', 'novo'])
    accept(a, () => true)
    expect(s.cards.listPurchases(card.id)).toHaveLength(3)
  })

  it('o café de todo dia não é repetido', () => {
    const { accept, analyzeCard, status } = ready()
    accept(analyzeCard('2027-01', [{ date: '2026-12-05', description: 'CAFE', amountCents: -500 }]))
    expect(status(analyzeCard('2027-01', [
      { date: '2026-12-05', description: 'CAFE', amountCents: -500 },
      { date: '2026-12-06', description: 'CAFE', amountCents: -500 }
    ]))).toEqual(['ja_importado', 'novo'])
  })

  it('linha importada e depois excluída volta como possível repetida', () => {
    const { s, card, accept, analyzeCard, status } = ready()
    accept(analyzeCard('2027-01', [lines[0]!]))
    s.cards.deletePurchase(s.cards.listPurchases(card.id)[0]!.id)
    expect(status(analyzeCard('2027-01', [lines[0]!]))).toEqual(['possivel_repetido'])
  })

  it('pede o mês, recusa outra moeda e linha depois do vencimento', () => {
    const { s, card, analyzeCard, status } = ready()
    expect(() => s.statements.analyze(statement('cartao', lines), 'f', { cardId: card.id })).toThrow(/mês/)
    expect(() => s.statements.analyze(statement('cartao', lines, { currency: 'USD' }), 'f', { cardId: card.id })).toThrow(/outra moeda/)
    expect(() => s.statements.analyze(statement('cartao', []), 'f', { cardId: card.id })).toThrow(/nenhuma/)
    expect(status(analyzeCard('2026-11', [lines[0]!]))).toEqual(['bloqueado'])
  })
})

describe('Extrato da conta', () => {
  it('separa receita, despesa, transferência e saldo; confere o saldo final', () => {
    const { s, conta, accept, analyzeAccount, status } = ready()
    const a = analyzeAccount(
      [
        { date: '2026-12-01', description: 'SALDO DO DIA', amountCents: 5, hint: 'saldo' },
        { date: '2026-12-05', description: 'PAGTO SALARIO', amountCents: 300_000 },
        { date: '2026-12-06', description: 'COMPRA CARTAO DEBITO DROGASIL 12', amountCents: -5_000 },
        { date: '2026-09-30', description: 'PIX ENVIADO ANA', amountCents: -100 }
      ],
      { closingBalance: { date: '2026-12-31', cents: 1_295_000 } }
    )
    expect(status(a)).toEqual(['ignorado', 'novo', 'novo', 'bloqueado'])
    expect(a.rows[1]).toMatchObject({ type: 'receita', suggestion: { categoryId: s.categoryId('Salário') } })
    expect(a.rows[2]).toMatchObject({ type: 'despesa', suggestion: { categoryId: s.categoryId('Farmácia') } })
    expect(a.closingBalance).toEqual({ date: '2026-12-31', bankCents: 1_295_000, appCents: 1_000_000 })
    accept(a)
    expect(s.accounts.get(conta.id).balanceCents).toBe(1_295_000)
  })

  it('pagamento de fatura: sem a fatura, explica; com ela, paga e não vira despesa', () => {
    const { s, card, accept, analyzeCard, analyzeAccount, status } = ready()
    const pay: L = { date: '2026-12-10', description: 'PAGTO FATURA CARTAO', amountCents: -4_000, hint: 'pagamento_fatura' }
    const before = analyzeAccount([pay])
    expect(status(before)).toEqual(['bloqueado'])
    expect(before.rows[0]!.message).toMatch(/Importe a fatura primeiro/)
    accept(analyzeCard('2026-12', [{ date: '2026-11-20', description: 'NETFLIX', amountCents: -4_000 }]))
    accept(analyzeAccount([pay]))
    expect(s.cards.listInvoices(card.id)[0]).toMatchObject({ paidCents: 4_000, remainingCents: 0 })
    expect(s.movements.summary({ start: '2026-12-01', end: '2026-12-31' }).expenseCents).toBe(4_000)
    expect(status(analyzeAccount([pay]))).toEqual(['ja_importado'])
  })

  it('dois pagamentos não passam do que falta na fatura', () => {
    const { accept, analyzeCard, analyzeAccount, status } = ready()
    accept(analyzeCard('2026-12', [{ date: '2026-11-20', description: 'NETFLIX', amountCents: -4_000 }]))
    const pay = (date: string): L => ({ date, description: 'FATURA', amountCents: -3_000, hint: 'pagamento_fatura' })
    expect(status(analyzeAccount([pay('2026-12-09'), pay('2026-12-10')]))).toEqual(['novo', 'bloqueado'])
  })

  it('lançamento pendente parecido é marcado como pago, e desfazer devolve como era', () => {
    const { s, conta, accept, analyzeAccount } = ready()
    const id = s.transactions.create(expense(s.categoryId('Energia elétrica'), null, { description: 'Luz', amountCents: 12_000, status: 'pendente', date: '2026-12-01', dueDate: '2026-12-10' }))
    const before = s.movements.list({})
    const a = analyzeAccount([{ date: '2026-12-09', description: 'BOLETO ENEL', amountCents: -12_000 }])
    expect(a.rows[0]).toMatchObject({ type: 'pagar_pendente', pendingId: id, status: 'novo' })
    const { batchId } = accept(a)
    expect(s.movements.list({})).toEqual([expect.objectContaining({ id, status: 'efetivada', date: '2026-12-09' })])
    expect(s.accounts.get(conta.id).balanceCents).toBe(988_000)
    s.statements.undo(batchId)
    expect(s.movements.list({})).toEqual(before)
    expect(s.accounts.get(conta.id).balanceCents).toBe(1_000_000)
  })

  it('transferência importada numa conta é reconhecida no extrato da outra', () => {
    const { s, conta, analyzeAccount } = ready()
    const outra = s.accounts.create(account({ name: 'Nubank', initialBalanceDate: '2026-10-01' }))
    const a = analyzeAccount([{ date: '2026-12-05', description: 'PIX ENVIADO', amountCents: -7_000, hint: 'transferencia_propria' }])
    const row = { id: 'l0', type: 'transferencia' as const }
    expect(() => s.statements.import({ token: a.token, rows: [row] })).toThrow(/outra conta/)
    // O erro não gasta a análise: dá para corrigir e tentar de novo.
    s.statements.import({ token: a.token, rows: [{ ...row, otherAccountId: outra.id }] })
    expect(s.accounts.get(outra.id).balanceCents).toBe(7_000)
    expect(s.accounts.get(conta.id).balanceCents).toBe(993_000)
    const b = s.statements.analyze(statement('conta', [{ date: '2026-12-05', description: 'PIX RECEBIDO', amountCents: 7_000 }]), 'x', { accountId: outra.id })
    expect(b.rows[0]!.status).toBe('possivel_repetido')
  })

  it('aplicação e resgate viram movimento do investimento', () => {
    const { s, conta, analyzeAccount } = ready()
    const cdb = s.investments.create({ name: 'CDB', type: 'cdb', applicationDate: '2026-10-01' })
    const a = analyzeAccount([
      { date: '2026-12-06', description: 'RESGATE CDB', amountCents: 2_000, hint: 'resgate' },
      { date: '2026-12-05', description: 'APLICACAO CDB', amountCents: -10_000, hint: 'aplicacao' }
    ])
    const { batchId } = s.statements.import({ token: a.token, rows: a.rows.map((r) => ({ id: r.id, type: 'investimento', investmentId: cdb.id })) })
    expect(s.investments.get(cdb.id).currentValueCents).toBe(8_000)
    s.statements.undo(batchId)
    expect(s.investments.get(cdb.id).currentValueCents).toBe(0)
    expect(s.accounts.get(conta.id).balanceCents).toBe(1_000_000)
  })
})

describe('Gravação e desfazer', () => {
  const two: L[] = [
    { date: '2026-12-05', description: 'LOJA NOVA 12', amountCents: -5_000 },
    { date: '2026-12-06', description: 'SHOPEE', amountCents: -3_000 }
  ]

  it('falha no meio não grava nada', () => {
    const { s, analyzeAccount, outros } = ready()
    const a = analyzeAccount(two)
    expect(() => s.statements.import({ token: a.token, rows: [{ id: 'l0', type: 'despesa', categoryId: outros }, { id: 'l1', type: 'despesa' }] })).toThrow(
      /Nada foi importado.*SHOPEE.*categoria/
    )
    expect(s.movements.list({})).toEqual([])
    expect(s.statements.listBatches()).toEqual([])
    expect(s.categoryRules.list()).toEqual([])
  })

  it('token vale uma vez, e a análise velha é recusada', () => {
    const { s, conta, accept, analyzeAccount, outros } = ready()
    const a = analyzeAccount(two)
    accept(a)
    expect(() => accept(a)).toThrow(/não vale mais/)
    const b = analyzeAccount([{ date: '2026-12-08', description: 'X', amountCents: -1 }])
    s.transactions.create(expense(outros, conta.id))
    expect(() => accept(b)).toThrow(/mudaram/)
  })

  it('a interface não escolhe tipo fora da lista, linha repetida nem linha inexistente', () => {
    const { s, analyzeAccount, outros } = ready()
    const a = analyzeAccount(two)
    const row = { id: 'l0', type: 'despesa' as const, categoryId: outros }
    expect(() => s.statements.import({ token: a.token, rows: [{ ...row, type: 'receita' }] })).toThrow(/Tipo inválido/)
    const b = analyzeAccount(two)
    expect(() => s.statements.import({ token: b.token, rows: [row, row] })).toThrow(/não confere/)
    const c = analyzeAccount(two)
    expect(() => s.statements.import({ token: c.token, rows: [{ ...row, id: 'zz' }] })).toThrow(/não confere/)
  })

  it('aprende a loja escolhida e usa na próxima, sem aprender loja que vende de tudo', () => {
    const { s, analyzeAccount } = ready()
    const a = analyzeAccount(two)
    const lazer = s.categoryId('Lazer')
    s.statements.import({ token: a.token, rows: [{ id: 'l0', type: 'despesa', categoryId: lazer }, { id: 'l1', type: 'despesa', categoryId: lazer }] })
    expect(s.categoryRules.list().map((r) => r.label)).toEqual(['LOJA NOVA 12'])
    const b = analyzeAccount([{ date: '2026-12-09', description: 'LOJA NOVA 77', amountCents: -100 }])
    expect(b.rows[0]!.suggestion).toEqual({ categoryId: lazer, source: 'aprendida', review: false })
  })

  it('desfazer a fatura remove tudo; depois ela pode ser importada de novo', () => {
    const { s, card, accept, analyzeCard, status } = ready()
    const lines = [tv(5), { date: '2026-11-20', description: 'NETFLIX', amountCents: -4_000 }, { date: '2026-11-21', description: 'Estorno', amountCents: 1_000 }]
    const { batchId, created } = accept(analyzeCard('2026-12', lines))
    expect(created).toBe(3)
    expect(s.statements.listBatches()).toEqual([expect.objectContaining({ id: batchId, targetName: 'Roxinho', target: 'cartao', invoiceMonth: '2026-12', itemCount: 3 })])
    expect(s.statements.undo(batchId)).toEqual({ removed: 3 })
    expect(s.cards.listInvoices(card.id)).toEqual([])
    expect(s.cards.listPurchases(card.id)).toEqual([])
    expect(s.statements.listBatches()).toEqual([])
    expect(status(analyzeCard('2026-12', lines))).toEqual(['novo', 'novo', 'novo'])
    expect(() => s.statements.undo(batchId)).toThrow(/não encontrada/)
  })

  it('desfazer pula o que o usuário já excluiu e recusa se a fatura foi paga', () => {
    const { s, conta, card, accept, analyzeCard } = ready()
    const { batchId } = accept(analyzeCard('2026-12', [{ date: '2026-11-20', description: 'A', amountCents: -4_000 }, { date: '2026-11-21', description: 'B', amountCents: -1_000 }]))
    s.cards.deletePurchase(s.cards.listPurchases(card.id).find((p) => p.description === 'A')!.id)
    const pay = s.cards.payInvoice({ invoiceId: s.cards.listInvoices(card.id)[0]!.id, accountId: conta.id, amountCents: 1_000, date: '2026-12-09' })
    expect(() => s.statements.undo(batchId)).toThrow(/nada mudou.*Exclua o pagamento/)
    expect(s.cards.listPurchases(card.id)).toHaveLength(1)
    s.cards.deletePayment(pay)
    expect(s.statements.undo(batchId)).toEqual({ removed: 1 })
  })
})
