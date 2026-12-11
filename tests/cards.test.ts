import { describe, expect, it } from 'vitest'
import { installmentPlan, invoiceDates, invoiceMonthForPurchase } from '@shared/cards'
import type { CardInput, PurchaseInput } from '@shared/schemas/cards'
import { account, expense, income, setup } from './fixtures'

const card = (o: Partial<CardInput> = {}): CardInput => ({
  name: 'Nubank Roxinho',
  institution: 'Nubank',
  limitCents: 500_000,
  closingDay: 3,
  dueDay: 10,
  color: '#8b5cf6',
  ...o
})

const purchase = (cardId: number, categoryId: number, o: Partial<PurchaseInput> = {}): PurchaseInput => ({
  cardId,
  description: 'Compra',
  totalCents: 10_000,
  categoryId,
  purchaseDate: '2026-12-05',
  installmentCount: 1,
  ...o
})

describe('Calendário da fatura', () => {
  it('fechamento antes do vencimento no mesmo mês', () => {
    expect(invoiceDates('2027-01', 3, 10)).toEqual({ closingDate: '2027-01-03', dueDate: '2027-01-10' })
  })
  it('fechamento no mês anterior quando o vencimento é no começo do mês', () => {
    expect(invoiceDates('2027-01', 25, 5)).toEqual({ closingDate: '2026-12-25', dueDate: '2027-01-05' })
  })
  it('ajusta dias inexistentes (31 em fevereiro)', () => {
    expect(invoiceDates('2027-03', 31, 10)).toEqual({ closingDate: '2027-02-28', dueDate: '2027-03-10' })
  })
  it('compra no dia do fechamento ou depois vai para a fatura seguinte', () => {
    expect(invoiceMonthForPurchase('2026-12-02', 3, 10)).toBe('2026-12')
    expect(invoiceMonthForPurchase('2026-12-03', 3, 10)).toBe('2027-01')
    expect(invoiceMonthForPurchase('2026-12-24', 25, 5)).toBe('2027-01')
    expect(invoiceMonthForPurchase('2026-12-25', 25, 5)).toBe('2027-02')
    expect(invoiceMonthForPurchase('2026-12-31', 25, 5)).toBe('2027-02')
  })
  it('divide parcelas sem perder centavos, uma por fatura', () => {
    const plan = installmentPlan(10_000, 3, '2027-01')
    expect(plan.map((p) => p.amountCents)).toEqual([3334, 3333, 3333])
    expect(plan.map((p) => p.invoiceMonth)).toEqual(['2027-01', '2027-02', '2027-03'])
  })
})

describe('Cartões e compras', () => {
  it('compra parcelada cria uma parcela por fatura e compromete o limite total', () => {
    const s = setup()
    const c = s.cards.create(card())
    s.cards.createPurchase(purchase(c.id, s.categoryId('Tecnologia'), { totalCents: 300_000, installmentCount: 10, purchaseDate: '2026-12-05' }))

    const invoices = s.cards.listInvoices(c.id)
    expect(invoices).toHaveLength(10)
    expect(invoices[0]).toMatchObject({ referenceMonth: '2027-01', totalCents: 30_000, dueDate: '2027-01-10', status: 'aberta' })
    expect(invoices[9]!.referenceMonth).toBe('2027-10')

    const view = s.cards.get(c.id)
    expect(view.committedCents).toBe(300_000)
    expect(view.availableCents).toBe(200_000)
    expect(view.currentInvoiceMonth).toBe('2027-01')
    expect(view.currentInvoiceCents).toBe(30_000)
  })

  it('compra no cartão não altera saldo de nenhuma conta', () => {
    const s = setup()
    const a = s.accounts.create(account({ initialBalanceCents: 100_000 }))
    const c = s.cards.create(card())
    s.cards.createPurchase(purchase(c.id, s.categoryId('Mercado')))
    expect(s.accounts.get(a.id).balanceCents).toBe(100_000)
  })

  it('pagamento da fatura reduz a conta, libera limite e NÃO vira despesa', () => {
    const s = setup('2027-01-05')
    const a = s.accounts.create(account({ initialBalanceCents: 100_000 }))
    const c = s.cards.create(card())
    s.cards.createPurchase(purchase(c.id, s.categoryId('Mercado'), { totalCents: 25_000, purchaseDate: '2026-12-20' }))
    const [inv] = s.cards.listInvoices(c.id)
    expect(inv!.status).toBe('fechada')

    s.cards.payInvoice({ invoiceId: inv!.id, accountId: a.id, amountCents: 25_000, date: '2027-01-05' })
    expect(s.accounts.get(a.id).balanceCents).toBe(75_000)
    expect(s.cards.get(c.id).availableCents).toBe(500_000)
    expect(s.cards.listInvoices(c.id)[0]!.status).toBe('paga')

    // Despesa conta uma única vez: a parcela no mês de vencimento. O pagamento não soma.
    const jan = s.movements.summary({ start: '2027-01-01', end: '2027-01-31' })
    expect(jan.expenseCents).toBe(25_000)
    expect(jan.cardExpenseCents).toBe(25_000)
    expect(jan.cashExpenseCents).toBe(0)
    const kinds = s.movements.list({ start: '2027-01-01', end: '2027-01-31' }).map((r) => r.kind).sort()
    expect(kinds).toEqual(['cartao', 'pagamento_fatura'])
  })

  it('pagamento parcial mantém a fatura em aberto e não aceita valor acima do restante', () => {
    const s = setup('2027-01-05')
    const a = s.accounts.create(account({ initialBalanceCents: 100_000 }))
    const c = s.cards.create(card())
    s.cards.createPurchase(purchase(c.id, s.categoryId('Mercado'), { totalCents: 25_000, purchaseDate: '2026-12-20' }))
    const [inv] = s.cards.listInvoices(c.id)
    s.cards.payInvoice({ invoiceId: inv!.id, accountId: a.id, amountCents: 10_000, date: '2027-01-05' })
    expect(s.cards.listInvoices(c.id)[0]).toMatchObject({ status: 'fechada', remainingCents: 15_000 })
    expect(() => s.cards.payInvoice({ invoiceId: inv!.id, accountId: a.id, amountCents: 15_001, date: '2027-01-05' })).toThrow(/maior que o restante/)
  })

  it('fatura vencida e não paga é marcada como atrasada', () => {
    const s = setup('2027-01-11')
    const c = s.cards.create(card())
    s.cards.createPurchase(purchase(c.id, s.categoryId('Mercado'), { purchaseDate: '2026-12-20' }))
    expect(s.cards.listInvoices(c.id)[0]).toMatchObject({ status: 'fechada', overdue: true })
  })

  it('não paga fatura com VA/VR nem deixa dinheiro em espécie negativo', () => {
    const s = setup('2027-01-05')
    const va = s.accounts.create(account({ name: 'VA', type: 'vale_alimentacao', initialBalanceCents: 100_000, monthlyCreditCents: 80_000, creditDay: 5 }))
    const cash = s.accounts.create(account({ name: 'Carteira', type: 'carteira', initialBalanceCents: 5_000 }))
    const c = s.cards.create(card())
    s.cards.createPurchase(purchase(c.id, s.categoryId('Mercado'), { purchaseDate: '2026-12-20' }))
    const [inv] = s.cards.listInvoices(c.id)
    expect(() => s.cards.payInvoice({ invoiceId: inv!.id, accountId: va.id, amountCents: 1000, date: '2027-01-05' })).toThrow(/VA\/VR/)
    expect(() => s.cards.payInvoice({ invoiceId: inv!.id, accountId: cash.id, amountCents: 10_000, date: '2027-01-05' })).toThrow(/Saldo insuficiente/)
    expect(s.cards.listInvoices(c.id)[0]!.paidCents).toBe(0)
  })

  it('editar compra redistribui parcelas e remove faturas vazias', () => {
    const s = setup()
    const c = s.cards.create(card())
    const id = s.cards.createPurchase(purchase(c.id, s.categoryId('Lazer'), { totalCents: 60_000, installmentCount: 6 }))
    s.cards.updatePurchase(id, purchase(c.id, s.categoryId('Lazer'), { totalCents: 60_000, installmentCount: 2 }))
    const invoices = s.cards.listInvoices(c.id)
    expect(invoices.map((i) => i.totalCents)).toEqual([30_000, 30_000])
  })

  it('compra com fatura paga fica travada: só descrição/categoria mudam e não pode ser excluída', () => {
    const s = setup('2027-01-05')
    const a = s.accounts.create(account({ initialBalanceCents: 100_000 }))
    const c = s.cards.create(card())
    const id = s.cards.createPurchase(purchase(c.id, s.categoryId('Lazer'), { purchaseDate: '2026-12-20', totalCents: 20_000, installmentCount: 2 }))
    const [inv] = s.cards.listInvoices(c.id)
    s.cards.payInvoice({ invoiceId: inv!.id, accountId: a.id, amountCents: 10_000, date: '2027-01-05' })

    expect(s.cards.listPurchases(c.id)[0]).toMatchObject({ locked: true, remainingInstallments: 1, remainingCents: 10_000 })
    expect(() => s.cards.updatePurchase(id, purchase(c.id, s.categoryId('Lazer'), { purchaseDate: '2026-12-20', totalCents: 30_000, installmentCount: 2 }))).toThrow(/descrição, categoria/)
    s.cards.updatePurchase(id, purchase(c.id, s.categoryId('Viagens'), { description: 'Passeio', purchaseDate: '2026-12-20', totalCents: 20_000, installmentCount: 2 }))
    expect(s.cards.listPurchases(c.id)[0]!.categoryName).toBe('Viagens')
    expect(() => s.cards.deletePurchase(id)).toThrow(/Exclua o pagamento/)
  })

  it('valida categoria de despesa, nome duplicado, arquivamento e exclusão', () => {
    const s = setup()
    const c = s.cards.create(card())
    expect(() => s.cards.create(card({ name: ' nubank roxinho ' }))).toThrow(/Já existe/)
    expect(() => s.cards.createPurchase(purchase(c.id, s.categoryId('Salário')))).toThrow(/categoria de despesa/)
    const id = s.cards.createPurchase(purchase(c.id, s.categoryId('Mercado')))
    expect(() => s.cards.setArchived(c.id, true)).toThrow(/a pagar/)
    expect(() => s.cards.delete(c.id)).toThrow(/compras registradas/)
    s.cards.deletePurchase(id)
    expect(s.cards.listInvoices(c.id)).toHaveLength(0)
    s.cards.delete(c.id)
    expect(s.cards.list()).toHaveLength(0)
  })

  it('mudar o fechamento recalcula datas das faturas sem pagamento', () => {
    const s = setup()
    const c = s.cards.create(card())
    s.cards.createPurchase(purchase(c.id, s.categoryId('Mercado')))
    s.cards.update(c.id, card({ closingDay: 1, dueDay: 8 }))
    expect(s.cards.listInvoices(c.id)[0]).toMatchObject({ closingDate: '2027-01-01', dueDate: '2027-01-08' })
  })
})

describe('Cartão nos relatórios do período', () => {
  it('parcelas entram nas categorias e nos totais no mês de vencimento de cada fatura', () => {
    const s = setup()
    const a = s.accounts.create(account({ initialBalanceCents: 100_000 }))
    const c = s.cards.create(card())
    const tec = s.categoryId('Tecnologia')
    s.cards.createPurchase(purchase(c.id, tec, { totalCents: 90_000, installmentCount: 3, purchaseDate: '2026-12-05' }))
    s.transactions.create(expense(tec, a.id, { amountCents: 5_000, date: '2027-02-02' }))
    s.transactions.create(income(s.categoryId('Salário'), a.id, { amountCents: 500_000, date: '2027-02-05' }))

    const feb = { start: '2027-02-01', end: '2027-02-28' }
    const spending = s.categories.spending(feb).find((x) => x.categoryId === tec)!
    expect(spending).toMatchObject({ conventionalCents: 5_000, cardCents: 30_000, totalCents: 35_000 })

    const sum = s.movements.summary(feb)
    expect(sum).toMatchObject({ incomeCents: 500_000, expenseCents: 35_000, cashExpenseCents: 5_000, cardExpenseCents: 30_000, balanceCents: 465_000 })

    // Filtros: por cartão só o cartão; por conta, nada do cartão
    expect(s.movements.list({ ...feb, cardId: c.id }).map((r) => r.kind)).toEqual(['cartao'])
    expect(s.movements.summary({ ...feb, accountId: a.id }).cardExpenseCents).toBe(0)
    expect(s.movements.list({ ...feb, types: ['cartao'] })[0]).toMatchObject({ installmentNumber: 2, installmentCount: 3 })
    expect(s.movements.list({ search: 'roxinho' })).toHaveLength(3)
  })
})
