import { describe, expect, it } from 'vitest'
import { account, expense, income, setup } from './fixtures'

describe('Contas e Carteiras', () => {
  it('cadastra contas e define a natureza pelo tipo', () => {
    const s = setup()
    const nubank = s.accounts.create(account({ initialBalanceCents: 150000 }))
    const va = s.accounts.create(
      account({ name: 'VA', type: 'vale_alimentacao', initialBalanceCents: 60000, monthlyCreditCents: 80000, creditDay: 5 })
    )
    expect(nubank).toMatchObject({ nature: 'convencional', group: 'banco', balanceCents: 150000 })
    expect(va).toMatchObject({ nature: 'beneficio', group: 'beneficio', monthlyCreditCents: 80000, creditDay: 5 })
  })

  it('ignora dados de benefício em conta convencional', () => {
    const s = setup()
    const c = s.accounts.create(account({ monthlyCreditCents: 1000, creditDay: 3 }))
    expect(c.monthlyCreditCents).toBeNull()
    expect(c.creditDay).toBeNull()
  })

  it('exige natureza para conta do tipo "outra"', () => {
    const s = setup()
    expect(() => s.accounts.create(account({ type: 'outra' }))).toThrow(/convencional ou saldo de benefício/)
    expect(s.accounts.create(account({ type: 'outra', nature: 'beneficio' })).nature).toBe('beneficio')
  })

  it('valida nome, cor e data', () => {
    const s = setup()
    expect(() => s.accounts.create(account({ name: '  ' }))).toThrow()
    expect(() => s.accounts.create(account({ color: 'red' }))).toThrow()
    expect(() => s.accounts.create(account({ initialBalanceDate: '2026-02-30' }))).toThrow()
    expect(() => s.accounts.create(account({ initialBalanceCents: 10.5 }))).toThrow()
  })

  it('separa dinheiro convencional, dinheiro físico e benefícios no resumo', () => {
    const s = setup()
    s.accounts.create(account({ name: 'Nubank', initialBalanceCents: 150000 }))
    s.accounts.create(account({ name: 'Inter', type: 'corrente', initialBalanceCents: 80000 }))
    s.accounts.create(account({ name: 'Carteira', type: 'dinheiro', initialBalanceCents: 15000 }))
    s.accounts.create(account({ name: 'VA', type: 'vale_alimentacao', initialBalanceCents: 60000 }))
    s.accounts.create(account({ name: 'VR', type: 'vale_refeicao', initialBalanceCents: 30000 }))

    const sum = s.accounts.summary()
    expect(sum.bankCents).toBe(230000)
    expect(sum.cashCents).toBe(15000)
    expect(sum.availableCents).toBe(245000) // benefícios NÃO entram no dinheiro disponível
    expect(sum.benefitCents).toBe(90000)
    expect(sum.distribution.reduce((p, d) => p + d.percent, 0)).toBeCloseTo(100, 0)
  })

  it('ajuste manual registra apenas a diferença', () => {
    const s = setup()
    const c = s.accounts.create(account({ initialBalanceCents: 10000 }))
    s.accounts.adjust({ id: c.id, targetBalanceCents: 12345, date: '2026-12-10' })
    expect(s.accounts.get(c.id).balanceCents).toBe(12345)
    s.accounts.adjust({ id: c.id, targetBalanceCents: 9000, date: '2026-12-10' })
    expect(s.accounts.get(c.id).balanceCents).toBe(9000)
    expect(() => s.accounts.adjust({ id: c.id, targetBalanceCents: 9000, date: '2026-12-10' })).toThrow(/já é o saldo/)
    // Ajustes não são receitas nem despesas.
    const sum = s.movements.summary({ start: '2026-12-01', end: '2026-12-31' })
    expect(sum.incomeCents).toBe(0)
    expect(sum.expenseCents).toBe(0)
  })

  it('não permite excluir conta com movimentações, mas permite arquivar com saldo zero', () => {
    const s = setup()
    const c = s.accounts.create(account({ initialBalanceCents: 5000 }))
    s.transactions.create(expense(s.categoryId('Lazer'), c.id, { amountCents: 5000 }))
    expect(() => s.accounts.delete(c.id)).toThrow(/arquivá-la/)
    s.accounts.setArchived(c.id, true)
    expect(s.accounts.get(c.id).archived).toBe(true)
    // Conta arquivada não recebe novos lançamentos.
    expect(() => s.transactions.create(expense(s.categoryId('Lazer'), c.id))).toThrow(/arquivada/)
    // Contas arquivadas não entram nos totais.
    expect(s.accounts.summary().availableCents).toBe(0)
  })

  it('não arquiva conta com saldo', () => {
    const s = setup()
    const c = s.accounts.create(account({ initialBalanceCents: 5000 }))
    expect(() => s.accounts.setArchived(c.id, true)).toThrow(/zerado/)
  })

  it('exclui conta sem movimentações', () => {
    const s = setup()
    const c = s.accounts.create(account())
    s.accounts.delete(c.id)
    expect(s.accounts.list()).toHaveLength(0)
  })

  it('não muda a natureza de conta com movimentações', () => {
    const s = setup()
    const c = s.accounts.create(account({ type: 'outra', nature: 'convencional', initialBalanceCents: 1000 }))
    s.transactions.create(income(s.categoryId('Salário'), c.id))
    expect(() => s.accounts.update(c.id, account({ type: 'vale_refeicao' }))).toThrow(/benefício/)
  })

  it('não move a data do saldo inicial para depois de movimentações existentes', () => {
    const s = setup()
    const c = s.accounts.create(account())
    s.transactions.create(income(s.categoryId('Salário'), c.id, { date: '2026-12-03' }))
    expect(() => s.accounts.update(c.id, account({ initialBalanceDate: '2026-12-04' }))).toThrow(/03\/12\/2026/)
    expect(s.accounts.update(c.id, account({ name: 'Nubank PF', initialBalanceDate: '2026-12-03' })).name).toBe('Nubank PF')
  })

  it('dinheiro físico não fica negativo', () => {
    const s = setup()
    const cash = s.accounts.create(account({ name: 'Carteira', type: 'dinheiro', initialBalanceCents: 5000 }))
    expect(() => s.transactions.create(expense(s.categoryId('Lazer'), cash.id, { amountCents: 5001 }))).toThrow(/Saldo insuficiente/)
    expect(s.accounts.get(cash.id).balanceCents).toBe(5000)
  })

  it('conta bancária pode ficar negativa (cheque especial)', () => {
    const s = setup()
    const bank = s.accounts.create(account({ type: 'corrente', initialBalanceCents: 1000 }))
    s.transactions.create(expense(s.categoryId('Moradia'), bank.id, { amountCents: 5000 }))
    expect(s.accounts.get(bank.id).balanceCents).toBe(-4000)
  })
})
