import { describe, expect, it } from 'vitest'
import { account, expense, income, setup } from './fixtures'

/**
 * Cenário de um mês completo passando por todos os módulos. Confere as regras
 * que evitam contagem em dobro e que os números batem entre as telas.
 */
function scenario() {
  const s = setup()
  const nubank = s.accounts.create(account({ initialBalanceCents: 1_000_000, initialBalanceDate: '2026-11-01' }))
  const carteira = s.accounts.create(account({ name: 'Carteira', type: 'dinheiro', initialBalanceCents: 20_000, initialBalanceDate: '2026-11-01' }))
  const va = s.accounts.create(account({ name: 'VA', type: 'vale_alimentacao', initialBalanceDate: '2026-11-01' }))
  const card = s.cards.create({ name: 'Cartão', institution: null, limitCents: 500_000, closingDay: 3, dueDay: 10, color: '#8b5cf6', notes: null })
  const salario = s.categoryId('Salário')

  // Novembro: salário e uma compra 3x que só começa a ser cobrada na fatura de dezembro.
  s.transactions.create(income(salario, nubank.id, { amountCents: 500_000, date: '2026-11-05' }))
  s.cards.createPurchase({ cardId: card.id, description: 'Geladeira', totalCents: 60_000, categoryId: s.categoryId('Moradia'), purchaseDate: '2026-11-20', installmentCount: 3 })

  // Dezembro
  s.transactions.createBenefitCredit({ accountId: va.id, amountCents: 80_000, date: '2026-12-01' })
  s.transactions.create(income(salario, nubank.id, { amountCents: 500_000, date: '2026-12-05' }))
  s.transactions.create(expense(s.categoryId('Mercado'), nubank.id, { amountCents: 30_000, date: '2026-12-06' }))
  s.transactions.create(expense(s.categoryId('Restaurantes'), va.id, { amountCents: 4_000, date: '2026-12-06' }))
  s.transfers.create({ fromAccountId: nubank.id, toAccountId: carteira.id, amountCents: 10_000, date: '2026-12-07' })
  const debt = s.debts.create({
    name: 'Empréstimo',
    creditor: null,
    originalAmountCents: 100_000,
    balanceCents: 100_000,
    balanceDate: '2026-12-01',
    monthlyInterestBp: null,
    contractDate: '2026-12-01',
    installmentCount: null,
    installmentCents: null,
    notes: null
  })
  const debtPayment = s.debts.pay({ debtId: debt.id, accountId: nubank.id, amountCents: 15_000, principalCents: 12_000, date: '2026-12-08' })
  const inv = s.investments.create({ name: 'CDB', type: 'cdb', applicationDate: '2026-12-08', initialAmountCents: 200_000, initialAccountId: nubank.id })
  const invoice = s.cards.listInvoices(card.id).find((i) => i.referenceMonth === '2026-12')!
  const invoicePayment = s.cards.payInvoice({ invoiceId: invoice.id, accountId: nubank.id, amountCents: 20_000, date: '2026-12-09' })
  s.accounts.adjust({ id: carteira.id, targetBalanceCents: 25_000, date: '2026-12-10' })

  return { s, nubank, carteira, va, card, debt, debtPayment, inv, invoicePayment }
}

describe('Fluxo completo do mês (sem contagem em dobro)', () => {
  it('receitas, despesas e saldo do mês contam cada coisa uma única vez', () => {
    const { s } = scenario()
    const dec = s.movements.summary({ start: '2026-12-01', end: '2026-12-31' })
    expect(dec).toMatchObject({
      incomeCents: 500_000, // crédito de VA não é receita
      cashExpenseCents: 30_000,
      cardExpenseCents: 20_000, // a parcela de dezembro, não o total da compra nem o pagamento da fatura
      expenseCents: 50_000,
      benefitExpenseCents: 4_000, // consumo de VA à parte
      debtPaymentCents: 15_000,
      investedCents: 200_000,
      balanceCents: 435_000 // transferência, aplicação, pagamento de fatura e ajuste não entram
    })
    const nov = s.movements.summary({ start: '2026-11-01', end: '2026-11-30' })
    expect(nov).toMatchObject({ incomeCents: 500_000, expenseCents: 0 }) // compra de novembro só pesa nas faturas
  })

  it('saldos das contas e patrimônio líquido', () => {
    const { s, nubank, carteira, va } = scenario()
    expect(s.accounts.get(nubank.id).balanceCents).toBe(1_000_000 + 500_000 + 500_000 - 30_000 - 10_000 - 15_000 - 200_000 - 20_000)
    expect(s.accounts.get(carteira.id).balanceCents).toBe(25_000)
    expect(s.accounts.get(va.id).balanceCents).toBe(76_000)
    const p = s.patrimony.current()
    expect(p).toMatchObject({ cashCents: 1_750_000, benefitCents: 76_000, investmentsCents: 200_000, debtsCents: 88_000, cardsCents: 40_000 })
    expect(p.netWorthCents).toBe(1_898_000)
    // O último ponto da evolução é o patrimônio de hoje.
    expect(s.patrimony.history(2).at(-1)!.netWorthCents).toBe(p.netWorthCents)
  })

  it('dashboard, planejamento e relatório mostram os mesmos números', () => {
    const { s } = scenario()
    const d = s.reports.dashboard('2026-12')
    const r = s.reports.report({ startMonth: '2026-11', endMonth: '2026-12' })
    const dec = r.months[1]!
    expect(dec.incomeCents).toBe(d.summary.incomeCents)
    expect(dec.expenseCents).toBe(d.summary.expenseCents)
    expect(dec.balanceCents).toBe(d.summary.balanceCents)
    expect(d.budget.spentCents).toBe(d.summary.expenseCents)
    expect(r.totals).toMatchObject({ incomeCents: 1_000_000, expenseCents: 50_000, benefitExpenseCents: 4_000, benefitCreditCents: 80_000 })
    // Soma das categorias = despesas + consumo de VA/VR do período.
    const byCategory = r.expenseCategories.reduce((t, c) => t + c.totalCents, 0)
    expect(byCategory).toBe(r.totals.expenseCents + r.totals.benefitExpenseCents)
    expect(r.cards[0]!.totalCents).toBe(r.totals.cardExpenseCents)
    expect(r.netWorth.at(-1)!.netWorthCents).toBe(d.patrimony.netWorthCents)
  })

  it('desfazer movimentações de dinheiro entre lugares não muda despesas nem patrimônio', () => {
    const { s, nubank, invoicePayment, inv, debtPayment } = scenario()
    const before = s.patrimony.current().netWorthCents
    const expenseBefore = s.movements.summary({ start: '2026-12-01', end: '2026-12-31' }).expenseCents

    s.cards.deletePayment(invoicePayment)
    expect(s.patrimony.current().cardsCents).toBe(60_000)
    const txId = s.investments.detail(inv.id).transactions[0]!.id
    s.investments.deleteTransaction(txId)

    expect(s.accounts.get(nubank.id).balanceCents).toBe(1_725_000 + 20_000 + 200_000)
    expect(s.patrimony.current().netWorthCents).toBe(before)
    expect(s.movements.summary({ start: '2026-12-01', end: '2026-12-31' }).expenseCents).toBe(expenseBefore)

    // Excluir um pagamento de dívida devolve o dinheiro e o saldo devedor; os juros pagos voltam ao patrimônio.
    s.debts.deletePayment(debtPayment)
    expect(s.patrimony.current().netWorthCents).toBe(before + 3_000)
  })
})
