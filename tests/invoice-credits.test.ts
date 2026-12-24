import { describe, expect, it } from 'vitest'
import { openDatabase } from '../src/main/db/connection'
import { migrate } from '../src/main/db/migrator'
import { MIGRATIONS } from '../src/main/db/migrations'
import { createServices } from '../src/main/services'
import { account, setup } from './fixtures'

function withCard() {
  const s = setup()
  const acc = s.accounts.create(account({ initialBalanceCents: 1_000_000, initialBalanceDate: '2026-10-01' }))
  const card = s.cards.create({ name: 'Roxinho', limitCents: 500_000, closingDay: 3, dueDay: 10, color: '#8b5cf6' })
  const buy = (totalCents: number, installmentCount = 1, category = 'Vestuário') =>
    s.cards.createPurchase({
      cardId: card.id,
      description: 'Loja',
      totalCents,
      categoryId: s.categoryId(category),
      purchaseDate: '2026-12-05',
      installmentCount
    })
  const refund = (amountCents: number, invoiceMonth = '2027-01', category = 'Vestuário') =>
    s.cards.createCredit({ cardId: card.id, description: 'Estorno Loja', amountCents, categoryId: s.categoryId(category), date: '2026-12-08', invoiceMonth })
  const invoice = (month: string) => s.cards.listInvoices(card.id).find((i) => i.referenceMonth === month)!
  return { s, acc, card, buy, refund, invoice }
}

describe('Estornos na fatura', () => {
  it('diminui o total da fatura, o limite usado e a despesa do mês, sem virar receita', () => {
    const { s, card, buy, refund, invoice } = withCard()
    buy(50_000)
    refund(8_000)
    expect(invoice('2027-01')).toMatchObject({ totalCents: 42_000, purchasesCents: 50_000, creditsCents: 8_000, carriedCents: 0, remainingCents: 42_000 })
    expect(s.cards.get(card.id)).toMatchObject({ committedCents: 42_000, availableCents: 458_000 })
    const month = s.movements.summary({ start: '2027-01-01', end: '2027-01-31' })
    expect(month).toMatchObject({ expenseCents: 42_000, cardExpenseCents: 42_000, incomeCents: 0 })
    const spending = s.categories.spending({ start: '2027-01-01', end: '2027-01-31' })
    expect(spending).toEqual([expect.objectContaining({ cardCents: 42_000, totalCents: 42_000 })])
    const report = s.reports.report({ startMonth: '2027-01', endMonth: '2027-01' })
    expect(report.cards[0]!.totalCents).toBe(42_000)
    expect(report.totals.expenseCents).toBe(42_000)
  })

  it('aparece no histórico e no detalhe da fatura', () => {
    const { s, card, buy, refund, invoice } = withCard()
    buy(50_000)
    refund(8_000)
    const rows = s.movements.list({ cardId: card.id })
    expect(rows.map((r) => r.source).sort()).toEqual(['cartao', 'estorno_cartao'])
    expect(s.cards.invoiceDetail(invoice('2027-01').id).credits).toEqual([expect.objectContaining({ amountCents: 8_000, categoryName: 'Vestuário' })])
    expect(s.movements.list({ search: 'estorno' })).toHaveLength(1)
  })

  it('a sobra do estorno passa para as faturas seguintes', () => {
    const { buy, refund, invoice, s, card } = withCard()
    buy(30_000, 3) // 100,00 em jan, fev e mar
    refund(25_000)
    expect(invoice('2027-01')).toMatchObject({ totalCents: 0, carriedCents: 0 })
    expect(invoice('2027-02')).toMatchObject({ totalCents: 0, carriedCents: 10_000 })
    expect(invoice('2027-03')).toMatchObject({ totalCents: 5_000, carriedCents: 5_000 })
    expect(s.cards.get(card.id).committedCents).toBe(5_000)
  })

  it('estorno numa fatura já paga vira crédito na próxima', () => {
    const { s, acc, buy, refund, invoice } = withCard()
    buy(20_000, 2)
    s.cards.payInvoice({ invoiceId: invoice('2027-01').id, accountId: acc.id, amountCents: 10_000, date: '2026-12-09' })
    refund(4_000)
    expect(invoice('2027-01')).toMatchObject({ totalCents: 6_000, paidCents: 10_000, remainingCents: 0 })
    expect(invoice('2027-02')).toMatchObject({ totalCents: 6_000, carriedCents: 4_000 })
    expect(() =>
      s.cards.payInvoice({ invoiceId: invoice('2027-02').id, accountId: acc.id, amountCents: 6_001, date: '2026-12-09' })
    ).toThrow(/maior que o restante/)
  })

  it('o patrimônio desconta o estorno da dívida do cartão', () => {
    const { s, buy, refund } = withCard()
    buy(50_000)
    const before = s.patrimony.current()
    refund(8_000)
    const after = s.patrimony.current()
    expect(after.netWorthCents - before.netWorthCents).toBe(8_000)
    expect(s.patrimony.pointAt('2026-12', '2026-12-31').netWorthCents - after.netWorthCents).toBe(0)
  })

  it('excluir o estorno devolve o valor e limpa a fatura vazia', () => {
    const { s, refund, invoice } = withCard()
    const id = refund(8_000)
    expect(invoice('2027-01').totalCents).toBe(0)
    s.cards.deleteCredit(id)
    expect(invoice('2027-01')).toBeUndefined()
    expect(() => s.cards.deleteCredit(id)).toThrow(/não encontrado/)
  })

  it('valida categoria, mês e valor; cartão e categoria em uso não podem ser excluídos', () => {
    const { s, card, refund } = withCard()
    expect(() => refund(8_000, '2027-01', 'Salário')).toThrow(/categoria de despesa/)
    expect(() => refund(8_000, '2026-11')).toThrow(/deve cair entre/)
    expect(() => refund(0)).toThrow()
    refund(8_000)
    expect(() => s.cards.delete(card.id)).toThrow(/estornos/)
    expect(() => s.categories.delete(s.categoryId('Vestuário'))).toThrow(/em uso/)
  })
})

describe('Migração 6', () => {
  for (const [name, version] of [['1.0', 3], ['1.1', 5]] as const) {
    it(`atualiza um banco da ${name} sem mudar os dados`, () => {
      const db = openDatabase(':memory:')
      migrate(db, MIGRATIONS.filter((m) => m.version <= version))
      db.exec(`
        INSERT INTO accounts (name, type, nature, initial_balance_cents, initial_balance_date, color)
          VALUES ('Itaú', 'corrente', 'convencional', 100000, '2026-12-01', '#8b5cf6');
        INSERT INTO credit_cards (name, limit_cents, closing_day, due_day, color) VALUES ('Roxinho', 500000, 3, 10, '#8b5cf6');
        INSERT INTO invoices (card_id, reference_month, closing_date, due_date) VALUES (1, '2027-01', '2027-01-03', '2027-01-10');
        INSERT INTO credit_card_purchases (card_id, description, total_cents, category_id, purchase_date, installment_count, first_invoice_month)
          VALUES (1, 'TV', 90000, 1, '2026-12-05', 1, '2027-01');
        INSERT INTO installments (purchase_id, invoice_id, number, amount_cents) VALUES (1, 1, 1, 90000);
        INSERT INTO invoice_payments (invoice_id, account_id, amount_cents, date) VALUES (1, 1, 30000, '2026-12-08');
      `)
      expect(migrate(db)).toBe(MIGRATIONS.length)
      const s = createServices(db, { version: 't', databasePath: ':memory:' }, () => '2026-12-11')
      expect(s.cards.listInvoices(1)[0]).toMatchObject({ totalCents: 90_000, purchasesCents: 90_000, creditsCents: 0, paidCents: 30_000, remainingCents: 60_000 })
      expect(s.accounts.get(1).balanceCents).toBe(70_000)
    })
  }
})
