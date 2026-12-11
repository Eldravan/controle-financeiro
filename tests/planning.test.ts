import { describe, expect, it } from 'vitest'
import { budgetState } from '@shared/schemas/planning'
import { account, expense, income, setup } from './fixtures'

const card = { name: 'Cartão', institution: null, limitCents: 500_000, closingDay: 3, dueDay: 10, color: '#8b5cf6', notes: null }

describe('Planejamento mensal', () => {
  it('estado do limite: ok abaixo de 80%, alerta de 80% a 100%, estourado acima', () => {
    expect(budgetState(7_999, 10_000)).toBe('ok')
    expect(budgetState(8_000, 10_000)).toBe('alerta')
    expect(budgetState(10_000, 10_000)).toBe('alerta')
    expect(budgetState(10_001, 10_000)).toBe('estourado')
    expect(budgetState(0, 0)).toBe('ok')
  })

  it('realizado = dinheiro + parcelas de cartão do mês; VA/VR fica de fora dos limites', () => {
    const s = setup()
    const mercado = s.categoryId('Mercado')
    const a = s.accounts.create(account({ initialBalanceCents: 1_000_000 }))
    const va = s.accounts.create(account({ name: 'VA', type: 'vale_alimentacao', initialBalanceCents: 50_000 }))
    const c = s.cards.create(card)
    s.transactions.create(income(s.categoryId('Salário'), a.id, { amountCents: 500_000 }))
    s.transactions.create(expense(mercado, a.id, { amountCents: 30_000 }))
    s.transactions.create(expense(mercado, va.id, { amountCents: 20_000 }))
    // Compra em 3x em 20/11 → faturas de dez, jan, fev (vencimento dia 10).
    s.cards.createPurchase({ cardId: c.id, description: 'Feira', totalCents: 30_000, categoryId: mercado, purchaseDate: '2026-11-20', installmentCount: 3 })

    const b = s.planning.save({
      month: '2026-12',
      totalLimitCents: 100_000,
      savingsGoalCents: 300_000,
      investmentGoalCents: null,
      categoryLimits: [{ categoryId: mercado, limitCents: 50_000 }]
    })
    expect(b).toMatchObject({ exists: true, spentCents: 40_000, benefitSpentCents: 20_000, incomeCents: 500_000, savedCents: 460_000 })
    expect(b.totalState).toBe('ok')
    const m = b.categories.find((x) => x.categoryId === mercado)!
    expect(m).toMatchObject({ limitCents: 50_000, spentCents: 40_000, benefitCents: 20_000, state: 'alerta' })
    expect(m.percent).toBe(80)
  })

  it('soma dos limites por categoria não pode passar do limite total; só categorias de despesa', () => {
    const s = setup()
    expect(() =>
      s.planning.save({
        month: '2026-12',
        totalLimitCents: 10_000,
        savingsGoalCents: null,
        investmentGoalCents: null,
        categoryLimits: [
          { categoryId: s.categoryId('Mercado'), limitCents: 8_000 },
          { categoryId: s.categoryId('Lazer'), limitCents: 5_000 }
        ]
      })
    ).toThrow(/soma dos limites/)
    expect(() =>
      s.planning.save({
        month: '2026-12',
        totalLimitCents: null,
        savingsGoalCents: null,
        investmentGoalCents: null,
        categoryLimits: [{ categoryId: s.categoryId('Salário'), limitCents: 8_000 }]
      })
    ).toThrow(/categorias de despesa/)
  })

  it('salvar de novo substitui os limites; copiar do mês anterior; excluir', () => {
    const s = setup()
    const lazer = s.categoryId('Lazer')
    s.planning.save({ month: '2026-11', totalLimitCents: 200_000, savingsGoalCents: 50_000, investmentGoalCents: 20_000, categoryLimits: [{ categoryId: lazer, limitCents: 30_000 }] })
    expect(() => s.planning.copyPrevious('2026-11')).toThrow(/não tem planejamento/)
    const dec = s.planning.copyPrevious('2026-12')
    expect(dec).toMatchObject({ totalLimitCents: 200_000, savingsGoalCents: 50_000, investmentGoalCents: 20_000, previousExists: true })
    expect(dec.categories.map((c) => [c.categoryId, c.limitCents])).toEqual([[lazer, 30_000]])

    const again = s.planning.save({ month: '2026-12', totalLimitCents: null, savingsGoalCents: null, investmentGoalCents: null, categoryLimits: [] })
    expect(again.categories).toEqual([])
    expect(again.totalState).toBeNull()

    s.planning.delete('2026-12')
    expect(s.planning.get('2026-12').exists).toBe(false)
    expect(s.planning.get('2026-11').exists).toBe(true)
  })

  it('categoria com limite pode ser excluída (o limite sai junto)', () => {
    const s = setup()
    const nova = s.categories.create({ name: 'Academia', kind: 'despesa', color: '#22c55e', icon: 'dumbbell', food: false })
    s.planning.save({ month: '2026-12', totalLimitCents: null, savingsGoalCents: null, investmentGoalCents: null, categoryLimits: [{ categoryId: nova.id, limitCents: 10_000 }] })
    s.categories.delete(nova.id)
    expect(s.planning.get('2026-12').categories).toEqual([])
  })

  it('respeita o primeiro dia do mês configurado', () => {
    const s = setup()
    s.settings.update({ monthStartDay: 5 })
    const a = s.accounts.create(account({ initialBalanceCents: 100_000, initialBalanceDate: '2026-11-01' }))
    s.transactions.create(expense(s.categoryId('Lazer'), a.id, { amountCents: 1_000, date: '2026-12-04' }))
    s.transactions.create(expense(s.categoryId('Lazer'), a.id, { amountCents: 2_000, date: '2026-12-05' }))
    const b = s.planning.get('2026-12')
    expect(b).toMatchObject({ start: '2026-12-05', end: '2027-01-04', spentCents: 2_000 })
  })
})

describe('Dashboard e relatórios', () => {
  it('próximos vencimentos: pendentes e faturas, com atrasados primeiro', () => {
    const s = setup()
    const a = s.accounts.create(account({ initialBalanceCents: 100_000 }))
    const c = s.cards.create(card)
    s.transactions.create(expense(s.categoryId('Moradia'), a.id, { description: 'Aluguel', amountCents: 150_000, date: '2026-12-08', status: 'pendente' }))
    s.transactions.create(expense(s.categoryId('Moradia'), a.id, { description: 'Luz', amountCents: 20_000, date: '2027-03-01', status: 'pendente' }))
    s.cards.createPurchase({ cardId: c.id, description: 'Livro', totalCents: 5_000, categoryId: s.categoryId('Lazer'), purchaseDate: '2026-12-05', installmentCount: 1 })
    const up = s.reports.upcoming()
    expect(up.map((u) => [u.kind, u.description, u.date, u.overdue])).toEqual([
      ['despesa', 'Aluguel', '2026-12-08', true],
      ['fatura', 'Fatura Cartão', '2027-01-10', false]
    ])
  })

  it('dashboard resume o mês sem contar transferências, aplicações ou pagamento de fatura', () => {
    const s = setup()
    const a = s.accounts.create(account({ initialBalanceCents: 200_000 }))
    const b = s.accounts.create(account({ name: 'Inter' }))
    s.transactions.create(income(s.categoryId('Salário'), a.id, { amountCents: 500_000 }))
    s.transactions.create(expense(s.categoryId('Lazer'), a.id, { amountCents: 10_000 }))
    s.transfers.create({ fromAccountId: a.id, toAccountId: b.id, amountCents: 50_000, date: '2026-12-06' })
    s.investments.create({ name: 'CDB', type: 'cdb', applicationDate: '2026-12-07', initialAmountCents: 100_000, initialAccountId: a.id })
    const d = s.reports.dashboard('2026-12')
    expect(d.summary).toMatchObject({ incomeCents: 500_000, expenseCents: 10_000, balanceCents: 490_000 })
    expect(d.topCategories).toEqual([expect.objectContaining({ name: 'Lazer', totalCents: 10_000, percent: 100 })])
    expect(d.patrimony.netWorthCents).toBe(690_000)
    expect(d.months).toHaveLength(6)
    expect(d.months[5]).toMatchObject({ month: '2026-12', incomeCents: 500_000, expenseCents: 10_000, investedCents: 100_000 })
    expect(d.counts).toEqual({ accounts: 2, cards: 0, debts: 0, investments: 1 })
  })

  it('relatório por período: meses, totais, categorias, cartões e patrimônio', () => {
    const s = setup()
    const a = s.accounts.create(account({ initialBalanceCents: 100_000, initialBalanceDate: '2026-10-01' }))
    const va = s.accounts.create(account({ name: 'VR', type: 'vale_refeicao', initialBalanceDate: '2026-10-01' }))
    const c = s.cards.create(card)
    s.transactions.create(income(s.categoryId('Salário'), a.id, { amountCents: 300_000, date: '2026-11-05' }))
    s.transactions.create(income(s.categoryId('Freelance'), a.id, { amountCents: 100_000, date: '2026-12-05' }))
    s.transactions.create(expense(s.categoryId('Mercado'), a.id, { amountCents: 40_000, date: '2026-11-10' }))
    s.transactions.createBenefitCredit({ accountId: va.id, amountCents: 60_000, date: '2026-12-01' })
    s.transactions.create(expense(s.categoryId('Restaurantes'), va.id, { amountCents: 15_000, date: '2026-12-02' }))
    s.cards.createPurchase({ cardId: c.id, description: 'Fone', totalCents: 20_000, categoryId: s.categoryId('Tecnologia'), purchaseDate: '2026-10-20', installmentCount: 2 })

    const r = s.reports.report({ startMonth: '2026-10', endMonth: '2026-12' })
    expect(r.months.map((m) => m.month)).toEqual(['2026-10', '2026-11', '2026-12'])
    expect(r.months[1]).toMatchObject({ incomeCents: 300_000, expenseCents: 50_000, cardExpenseCents: 10_000 })
    expect(r.months[2]).toMatchObject({ incomeCents: 100_000, expenseCents: 10_000, benefitExpenseCents: 15_000, benefitCreditCents: 60_000 })
    expect(r.totals).toMatchObject({ incomeCents: 400_000, expenseCents: 60_000, benefitExpenseCents: 15_000 })
    expect(r.expenseCategories.map((x) => [x.name, x.totalCents])).toEqual([
      ['Mercado', 40_000],
      ['Tecnologia', 20_000],
      ['Restaurantes', 15_000]
    ])
    expect(r.incomeCategories.map((x) => [x.name, x.totalCents])).toEqual([
      ['Salário', 300_000],
      ['Freelance', 100_000]
    ])
    expect(r.cards).toEqual([expect.objectContaining({ name: 'Cartão', totalCents: 20_000, percent: 100 })])
    expect(r.netWorth.map((p) => p.date)).toEqual(['2026-10-31', '2026-11-30', '2026-12-11'])
    expect(r.netWorth[2]!.netWorthCents).toBe(100_000 + 400_000 - 40_000 + 45_000 - 20_000) // contas + VR − cartão a pagar
  })

  it('relatório limita o período a 24 meses e exige ordem correta', () => {
    const s = setup()
    expect(() => s.reports.report({ startMonth: '2024-01', endMonth: '2026-12' })).toThrow(/até 24 meses/)
    expect(() => s.reports.report({ startMonth: '2026-12', endMonth: '2026-01' })).toThrow()
  })
})
