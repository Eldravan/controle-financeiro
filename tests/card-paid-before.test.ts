import { describe, expect, it } from 'vitest'
import { installmentPlan } from '@shared/cards'
import { splitInstallments } from '@shared/money'
import type { CardInput, PurchaseInput } from '@shared/schemas/cards'
import { openDatabase } from '../src/main/db/connection'
import { migrate } from '../src/main/db/migrator'
import { MIGRATIONS } from '../src/main/db/migrations'
import { createServices } from '../src/main/services'
import { setup } from './fixtures'

/** Hoje nos testes: 2026-12-11. Cartão fecha dia 3 e vence dia 10. */
const card = (o: Partial<CardInput> = {}): CardInput => ({
  name: 'Nubank Roxinho',
  institution: 'Nubank',
  limitCents: 500_000,
  closingDay: 3,
  dueDay: 10,
  color: '#8b5cf6',
  ...o
})

const tv = (cardId: number, categoryId: number, o: Partial<PurchaseInput> = {}): PurchaseInput => ({
  cardId,
  description: 'TV da sala',
  totalCents: 100_000,
  categoryId,
  purchaseDate: '2026-08-20',
  installmentCount: 10,
  ...o
})

describe('Plano de parcelas com parcelas já pagas', () => {
  it('pula as já pagas, mantém a numeração original e não perde centavos', () => {
    const plan = installmentPlan(100_001, 10, '2027-01', 4)
    expect(plan.map((p) => p.number)).toEqual([5, 6, 7, 8, 9, 10])
    expect(plan.map((p) => p.invoiceMonth)).toEqual(['2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06'])
    const all = splitInstallments(100_001, 10)
    const paidBefore = all.slice(0, 4).reduce((a, b) => a + b, 0)
    expect(paidBefore + plan.reduce((t, p) => t + p.amountCents, 0)).toBe(100_001)
  })

  it('sem parcelas já pagas fica igual à 1.0', () => {
    expect(installmentPlan(10_000, 3, '2027-01', 0)).toEqual(installmentPlan(10_000, 3, '2027-01'))
  })
})

describe('Compra no cartão com parcelas pagas antes do app', () => {
  it('10x com 4 pagas lança só da 5/10 à 10/10, a partir da próxima fatura em aberto', () => {
    const s = setup()
    const c = s.cards.create(card())
    s.cards.createPurchase(tv(c.id, s.categoryId('Tecnologia'), { paidInstallmentsBefore: 4 }))

    const invoices = s.cards.listInvoices(c.id)
    expect(invoices.map((i) => i.referenceMonth)).toEqual(['2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06'])
    expect(invoices.every((i) => i.totalCents === 10_000)).toBe(true)

    const detail = s.cards.invoiceDetail(invoices[0]!.id)
    expect(detail.items[0]).toMatchObject({ number: 5, count: 10 })

    // Limite: só as 6 parcelas lançadas.
    const view = s.cards.list().find((x) => x.id === c.id)!
    expect(view.committedCents).toBe(60_000)
    expect(view.availableCents).toBe(440_000)

    const [p] = s.cards.listPurchases(c.id)
    expect(p).toMatchObject({ paidInstallmentsBefore: 4, remainingInstallments: 6, remainingCents: 60_000, firstInvoiceMonth: '2027-01' })
  })

  it('as parcelas já pagas não contam como despesa em nenhum mês', () => {
    const s = setup()
    const c = s.cards.create(card())
    s.cards.createPurchase(tv(c.id, s.categoryId('Tecnologia'), { paidInstallmentsBefore: 4 }))

    const r = s.reports.report({ startMonth: '2026-08', endMonth: '2027-06' })
    const byMonth = Object.fromEntries(r.months.map((m) => [m.month, m.cardExpenseCents]))
    for (const m of ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12']) expect(byMonth[m], m).toBe(0)
    expect(byMonth['2027-01']).toBe(10_000)
    expect(r.totals.cardExpenseCents).toBe(60_000)

    const rows = s.movements.list({ start: '2026-01-01', end: '2027-12-31' })
    const parcels = rows.filter((m) => m.source === 'cartao')
    expect(parcels.map((m) => (m.source === 'cartao' ? m.installmentNumber : 0)).sort((a, b) => a - b)).toEqual([5, 6, 7, 8, 9, 10])
    expect(parcels.every((m) => m.source === 'cartao' && m.paidInstallmentsBefore === 4)).toBe(true)
  })

  it('o usuário pode escolher a fatura da próxima parcela', () => {
    const s = setup()
    const c = s.cards.create(card())
    s.cards.createPurchase(tv(c.id, s.categoryId('Tecnologia'), { paidInstallmentsBefore: 4, firstInvoiceMonth: '2026-12' }))
    expect(s.cards.listInvoices(c.id).map((i) => i.referenceMonth)[0]).toBe('2026-12')
    // Fora da janela permitida.
    expect(() =>
      s.cards.createPurchase(tv(c.id, s.categoryId('Tecnologia'), { paidInstallmentsBefore: 4, firstInvoiceMonth: '2028-06' }))
    ).toThrow(/parcela 5 deve cair/i)
  })

  it('sem parcelas já pagas, a compra continua como na 1.0', () => {
    const s = setup()
    const c = s.cards.create(card())
    s.cards.createPurchase(tv(c.id, s.categoryId('Tecnologia'), { purchaseDate: '2026-12-05' }))
    const invoices = s.cards.listInvoices(c.id)
    expect(invoices).toHaveLength(10)
    expect(invoices[0]!.referenceMonth).toBe('2027-01')
    expect(s.cards.listPurchases(c.id)[0]!.paidInstallmentsBefore).toBe(0)
  })

  it('recusa valores inválidos (zod) e o banco também recusa (CHECK)', () => {
    const s = setup()
    const c = s.cards.create(card())
    const cat = s.categoryId('Tecnologia')
    expect(() => s.cards.createPurchase(tv(c.id, cat, { paidInstallmentsBefore: 10 }))).toThrow(/menos que o total/)
    expect(() => s.cards.createPurchase(tv(c.id, cat, { paidInstallmentsBefore: -1 }))).toThrow(/negativo/)
    expect(() => s.cards.createPurchase(tv(c.id, cat, { paidInstallmentsBefore: 1.5 }))).toThrow(/inteiro/)
    expect(() => s.cards.createPurchase(tv(c.id, cat, { installmentCount: 1, paidInstallmentsBefore: 1 }))).toThrow(/menos que o total/)
    expect(s.cards.listPurchases(c.id)).toHaveLength(0)

    const db = openDatabase(':memory:')
    migrate(db)
    db.prepare(`INSERT INTO credit_cards (name, limit_cents, closing_day, due_day, color) VALUES ('X', 1000, 3, 10, '#8b5cf6')`).run()
    const catId = (db.prepare(`SELECT id FROM categories WHERE kind = 'despesa' LIMIT 1`).get() as { id: number }).id
    const insert = (paid: number): void => {
      db.prepare(
        `INSERT INTO credit_card_purchases (card_id, description, total_cents, category_id, purchase_date, installment_count, first_invoice_month, paid_installments_before)
         VALUES (1, 'x', 1000, ?, '2026-12-01', 3, '2027-01', ?)`
      ).run(catId, paid)
    }
    expect(() => insert(3)).toThrow(/CHECK/)
    expect(() => insert(-1)).toThrow(/CHECK/)
    expect(() => insert(2)).not.toThrow()
  })

  it('editar muda as parcelas lançadas; excluir remove tudo', () => {
    const s = setup()
    const c = s.cards.create(card())
    const cat = s.categoryId('Tecnologia')
    const id = s.cards.createPurchase(tv(c.id, cat, { paidInstallmentsBefore: 4 }))

    s.cards.updatePurchase(id, tv(c.id, cat, { paidInstallmentsBefore: 7 }))
    expect(s.cards.listInvoices(c.id).map((i) => i.referenceMonth)).toEqual(['2027-01', '2027-02', '2027-03'])
    expect(s.cards.list()[0]!.committedCents).toBe(30_000)

    s.cards.updatePurchase(id, tv(c.id, cat, { paidInstallmentsBefore: 0, purchaseDate: '2026-12-05' }))
    expect(s.cards.listInvoices(c.id)).toHaveLength(10)

    s.cards.updatePurchase(id, tv(c.id, cat, { paidInstallmentsBefore: 2, description: 'TV nova' }))
    expect(s.cards.listPurchases(c.id)[0]).toMatchObject({ description: 'TV nova', paidInstallmentsBefore: 2, remainingInstallments: 8 })

    s.cards.deletePurchase(id)
    expect(s.cards.listPurchases(c.id)).toHaveLength(0)
    expect(s.cards.listInvoices(c.id)).toHaveLength(0)
    expect(s.cards.list()[0]!.committedCents).toBe(0)
  })
})

describe('Migração 5 a partir de um banco da 1.0', () => {
  it('compras antigas ficam com 0 parcelas já pagas e continuam funcionando', () => {
    const db = openDatabase(':memory:')
    // Banco como a 1.0 deixava (migrações 1 a 3).
    migrate(db, MIGRATIONS.filter((m) => m.version <= 3))
    db.prepare(`INSERT INTO credit_cards (name, limit_cents, closing_day, due_day, color) VALUES ('Antigo', 500000, 3, 10, '#8b5cf6')`).run()
    const catId = (db.prepare(`SELECT id FROM categories WHERE name = 'Tecnologia'`).get() as { id: number }).id
    db.prepare(
      `INSERT INTO credit_card_purchases (card_id, description, total_cents, category_id, purchase_date, installment_count, first_invoice_month)
       VALUES (1, 'Celular', 30000, ?, '2026-12-05', 3, '2027-01')`
    ).run(catId)
    for (let n = 1; n <= 3; n++) {
      const month = `2027-0${n}`
      db.prepare(`INSERT INTO invoices (card_id, reference_month, closing_date, due_date) VALUES (1, ?, ?, ?)`).run(month, `${month}-03`, `${month}-10`)
      db.prepare(`INSERT INTO installments (purchase_id, invoice_id, number, amount_cents) VALUES (1, ?, ?, 10000)`).run(n, n)
    }

    expect(migrate(db)).toBe(MIGRATIONS.length)
    const s = createServices(db, { version: 'test', databasePath: ':memory:' }, () => '2026-12-11')
    const [p] = s.cards.listPurchases(1)
    expect(p).toMatchObject({ description: 'Celular', paidInstallmentsBefore: 0, remainingInstallments: 3, remainingCents: 30_000 })
    expect(s.cards.list()[0]!.committedCents).toBe(30_000)
  })
})
