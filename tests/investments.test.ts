import { describe, expect, it } from 'vitest'
import type { InvestmentCreateInput } from '@shared/schemas/investments'
import { account, expense, income, setup } from './fixtures'

const inv = (o: Partial<InvestmentCreateInput> = {}): InvestmentCreateInput => ({
  name: 'CDB Banco Y',
  institution: 'Banco Y',
  type: 'cdb',
  applicationDate: '2026-12-02',
  ...o
})

describe('Investimentos', () => {
  it('aplicação sai da conta sem virar despesa; resgate volta sem virar receita', () => {
    const s = setup()
    const a = s.accounts.create(account({ initialBalanceCents: 500_000 }))
    const i = s.investments.create(inv({ initialAmountCents: 200_000, initialAccountId: a.id }))
    expect(s.accounts.get(a.id).balanceCents).toBe(300_000)
    expect(i).toMatchObject({ appliedCents: 200_000, currentValueCents: 200_000, profitCents: 0 })

    s.investments.addTransaction({ investmentId: i.id, kind: 'resgate', accountId: a.id, amountCents: 50_000, date: '2026-12-10' })
    expect(s.accounts.get(a.id).balanceCents).toBe(350_000)

    const sum = s.movements.summary({ start: '2026-12-01', end: '2026-12-31' })
    expect(sum).toMatchObject({ incomeCents: 0, expenseCents: 0, investedCents: 200_000, redeemedCents: 50_000, balanceCents: 0 })
    expect(s.movements.list({ types: ['investimento'] })).toHaveLength(2)
  })

  it('valor atual = última avaliação + movimentações posteriores; rendimento e % sobre o aplicado', () => {
    const s = setup()
    const i = s.investments.create(inv({ initialAmountCents: 100_000 })) // já investido antes do app
    s.investments.setValuation({ investmentId: i.id, date: '2026-12-05', valueCents: 110_000 })
    expect(s.investments.get(i.id)).toMatchObject({ currentValueCents: 110_000, profitCents: 10_000, profitBp: 1000 })

    // Aplicação no mesmo dia, registrada depois da avaliação, soma ao valor
    s.investments.addTransaction({ investmentId: i.id, kind: 'aplicacao', amountCents: 50_000, date: '2026-12-05' })
    expect(s.investments.get(i.id).currentValueCents).toBe(160_000)
    // Reavaliar no mesmo dia substitui a anterior e passa a incluir a aplicação
    s.investments.setValuation({ investmentId: i.id, date: '2026-12-05', valueCents: 161_000 })
    expect(s.investments.get(i.id).currentValueCents).toBe(161_000)
    expect(s.investments.detail(i.id).valuations).toHaveLength(1)

    s.investments.addTransaction({ investmentId: i.id, kind: 'resgate', amountCents: 61_000, date: '2026-12-08' })
    expect(s.investments.get(i.id)).toMatchObject({ currentValueCents: 100_000, profitCents: 11_000, netInvestedCents: 89_000 })
  })

  it('não resgata mais do que o valor e não usa VA/VR', () => {
    const s = setup()
    const va = s.accounts.create(account({ name: 'VA', type: 'vale_alimentacao', initialBalanceCents: 100_000, monthlyCreditCents: 80_000, creditDay: 5 }))
    const i = s.investments.create(inv({ initialAmountCents: 10_000 }))
    expect(() => s.investments.addTransaction({ investmentId: i.id, kind: 'resgate', amountCents: 10_001, date: '2026-12-05' })).toThrow(/maior que o valor/)
    expect(() => s.investments.addTransaction({ investmentId: i.id, kind: 'aplicacao', accountId: va.id, amountCents: 100, date: '2026-12-05' })).toThrow(/VA\/VR/)
    expect(() => s.investments.setValuation({ investmentId: i.id, date: '2026-12-20', valueCents: 1 })).toThrow(/futura/)
  })

  it('não aplica mais do que o dinheiro em espécie disponível (desfaz tudo)', () => {
    const s = setup()
    const cash = s.accounts.create(account({ name: 'Carteira', type: 'carteira', initialBalanceCents: 1_000 }))
    expect(() => s.investments.create(inv({ initialAmountCents: 5_000, initialAccountId: cash.id }))).toThrow(/Saldo insuficiente/)
    expect(s.investments.list()).toHaveLength(0)
  })

  it('arquivar exige valor zero; excluir exige não ter movimentações ligadas a contas', () => {
    const s = setup()
    const a = s.accounts.create(account({ initialBalanceCents: 500_000 }))
    const i = s.investments.create(inv({ initialAmountCents: 10_000, initialAccountId: a.id }))
    expect(() => s.investments.setArchived(i.id, true)).toThrow(/ainda vale/)
    expect(() => s.investments.delete(i.id)).toThrow(/ligada/)
    const resgate = s.investments.addTransaction({ investmentId: i.id, kind: 'resgate', accountId: a.id, amountCents: 10_000, date: '2026-12-11' })
    s.investments.setArchived(i.id, true)
    expect(s.investments.get(i.id).archived).toBe(true)
    expect(() => s.investments.addTransaction({ investmentId: i.id, kind: 'aplicacao', amountCents: 1, date: '2026-12-11' })).toThrow(/arquivado/)

    const t = s.investments.detail(i.id).transactions
    s.investments.deleteTransaction(resgate)
    s.investments.setArchived(i.id, false)
    s.investments.deleteTransaction(t.find((x) => x.kind === 'aplicacao')!.id)
    expect(s.accounts.get(a.id).balanceCents).toBe(500_000)
    s.investments.delete(i.id)
    expect(s.investments.list()).toHaveLength(0)
  })

  it('resumo por tipo e nome único', () => {
    const s = setup()
    s.investments.create(inv({ initialAmountCents: 30_000 }))
    s.investments.create(inv({ name: 'Tesouro Selic', type: 'tesouro_direto', initialAmountCents: 10_000 }))
    expect(() => s.investments.create(inv({ name: 'cdb banco y' }))).toThrow(/Já existe/)
    const sum = s.investments.summary()
    expect(sum.currentValueCents).toBe(40_000)
    expect(sum.byType.map((b) => [b.type, b.percent])).toEqual([
      ['cdb', 75],
      ['tesouro_direto', 25]
    ])
  })
})

describe('Patrimônio', () => {
  it('soma contas, benefícios e investimentos e desconta dívidas e cartões', () => {
    const s = setup()
    const a = s.accounts.create(account({ initialBalanceCents: 500_000 }))
    s.accounts.create(account({ name: 'VA', type: 'vale_alimentacao', initialBalanceCents: 60_000, monthlyCreditCents: 80_000, creditDay: 5 }))
    s.investments.create(inv({ initialAmountCents: 100_000, initialAccountId: a.id }))
    const c = s.cards.create({ name: 'Inter', limitCents: 100_000, closingDay: 3, dueDay: 10, color: '#f97316' })
    s.cards.createPurchase({ cardId: c.id, description: 'TV', totalCents: 40_000, categoryId: s.categoryId('Tecnologia'), purchaseDate: '2026-12-05', installmentCount: 4 })
    s.debts.create({ name: 'Empréstimo', originalAmountCents: 200_000, balanceCents: 150_000, balanceDate: '2026-12-01', contractDate: '2026-06-01' })

    expect(s.patrimony.current()).toEqual({
      cashCents: 400_000,
      benefitCents: 60_000,
      investmentsCents: 100_000,
      debtsCents: 150_000,
      cardsCents: 40_000,
      assetsCents: 560_000,
      liabilitiesCents: 190_000,
      netWorthCents: 370_000
    })
  })

  it('evolução mensal usa os valores de cada fim de mês', () => {
    const s = setup('2027-02-15')
    const a = s.accounts.create(account({ initialBalanceCents: 100_000, initialBalanceDate: '2026-12-01' }))
    s.transactions.create(income(s.categoryId('Salário'), a.id, { amountCents: 50_000, date: '2027-01-05' }))
    s.transactions.create(expense(s.categoryId('Mercado'), a.id, { amountCents: 20_000, date: '2027-02-03' }))
    const i = s.investments.create(inv({ applicationDate: '2027-01-10', initialAmountCents: 30_000, initialAccountId: a.id }))
    s.investments.setValuation({ investmentId: i.id, date: '2027-02-01', valueCents: 31_000 })

    const h = s.patrimony.history(4)
    expect(h.map((p) => p.month)).toEqual(['2026-11', '2026-12', '2027-01', '2027-02'])
    expect(h.map((p) => p.netWorthCents)).toEqual([0, 100_000, 150_000, 131_000])
    expect(h[3]).toMatchObject({ date: '2027-02-15', investmentsCents: 31_000 })
  })
})
