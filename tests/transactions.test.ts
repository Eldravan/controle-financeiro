import { describe, expect, it } from 'vitest'
import { account, expense, income, setup } from './fixtures'

const DEC = { start: '2026-12-01', end: '2026-12-31' }

describe('Receitas e despesas', () => {
  it('efetivadas atualizam o saldo; edição e exclusão recalculam', () => {
    const s = setup()
    const c = s.accounts.create(account({ initialBalanceCents: 100000 }))
    s.transactions.create(income(s.categoryId('Salário'), c.id, { amountCents: 500000 }))
    const { id } = { id: s.transactions.create(expense(s.categoryId('Mercado'), c.id, { amountCents: 25050 })) }
    expect(s.accounts.get(c.id).balanceCents).toBe(100000 + 500000 - 25050)

    s.transactions.update(id, expense(s.categoryId('Mercado'), c.id, { amountCents: 30000 }))
    expect(s.accounts.get(c.id).balanceCents).toBe(100000 + 500000 - 30000)

    s.transactions.delete(id)
    expect(s.accounts.get(c.id).balanceCents).toBe(600000)
  })

  it('mover lançamento de conta atualiza as duas contas', () => {
    const s = setup()
    const a = s.accounts.create(account({ name: 'A', initialBalanceCents: 10000 }))
    const b = s.accounts.create(account({ name: 'B', initialBalanceCents: 10000 }))
    const id = s.transactions.create(expense(s.categoryId('Lazer'), a.id, { amountCents: 3000 }))
    s.transactions.update(id, expense(s.categoryId('Lazer'), b.id, { amountCents: 3000 }))
    expect(s.accounts.get(a.id).balanceCents).toBe(10000)
    expect(s.accounts.get(b.id).balanceCents).toBe(7000)
  })

  it('pendentes não alteram saldo até serem efetivados', () => {
    const s = setup()
    const c = s.accounts.create(account({ initialBalanceCents: 200000 }))
    const id = s.transactions.create(
      expense(s.categoryId('Moradia'), null, { amountCents: 150000, status: 'pendente', dueDate: '2026-12-10' })
    )
    expect(s.accounts.get(c.id).balanceCents).toBe(200000)
    const sum = s.movements.summary(DEC)
    expect(sum.expenseCents).toBe(0)
    expect(sum.pendingExpenseCents).toBe(150000)
    expect(sum.pendingCount).toBe(1)

    s.transactions.settle({ id, accountId: c.id, date: '2026-12-10' })
    expect(s.accounts.get(c.id).balanceCents).toBe(50000)
    expect(s.movements.summary(DEC)).toMatchObject({ expenseCents: 150000, pendingExpenseCents: 0, pendingCount: 0 })
    expect(() => s.transactions.settle({ id, accountId: c.id, date: '2026-12-10' })).toThrow(/já está efetivado/)
  })

  it('exige conta para lançamentos efetivados', () => {
    const s = setup()
    expect(() => s.transactions.create(expense(s.categoryId('Lazer'), null))).toThrow(/conta/)
  })

  it('exige categoria compatível com o tipo', () => {
    const s = setup()
    const c = s.accounts.create(account())
    expect(() => s.transactions.create(expense(s.categoryId('Salário'), c.id))).toThrow(/receitas/)
    expect(() => s.transactions.create(income(s.categoryId('Lazer'), c.id))).toThrow(/despesas/)
  })

  it('recusa valores inválidos e datas anteriores ao saldo inicial', () => {
    const s = setup()
    const c = s.accounts.create(account())
    const cat = s.categoryId('Lazer')
    expect(() => s.transactions.create(expense(cat, c.id, { amountCents: 0 }))).toThrow()
    expect(() => s.transactions.create(expense(cat, c.id, { amountCents: -5 }))).toThrow()
    expect(() => s.transactions.create(expense(cat, c.id, { amountCents: 10.25 }))).toThrow()
    expect(() => s.transactions.create(expense(cat, c.id, { description: '' }))).toThrow()
    expect(() => s.transactions.create(expense(cat, c.id, { date: '2026-11-30' }))).toThrow(/anterior/)
  })

  it('não há erro de arredondamento ao somar muitos centavos', () => {
    const s = setup()
    const c = s.accounts.create(account())
    const cat = s.categoryId('Lazer')
    for (let i = 0; i < 100; i++) s.transactions.create(income(s.categoryId('Freelance'), c.id, { amountCents: 10 }))
    for (let i = 0; i < 30; i++) s.transactions.create(expense(cat, c.id, { amountCents: 3 }))
    expect(s.accounts.get(c.id).balanceCents).toBe(1000 - 90)
  })
})

describe('Transferências', () => {
  it('atualizam as duas contas e não são receita nem despesa', () => {
    const s = setup()
    const nubank = s.accounts.create(account({ name: 'Nubank', initialBalanceCents: 100000 }))
    const inter = s.accounts.create(account({ name: 'Inter', type: 'corrente', initialBalanceCents: 0 }))
    const cash = s.accounts.create(account({ name: 'Carteira', type: 'dinheiro', initialBalanceCents: 0 }))

    s.transfers.create({ fromAccountId: nubank.id, toAccountId: inter.id, amountCents: 30000, date: '2026-12-05' })
    const saque = s.transfers.create({ fromAccountId: inter.id, toAccountId: cash.id, amountCents: 20000, date: '2026-12-06' })

    expect(s.accounts.get(nubank.id).balanceCents).toBe(70000)
    expect(s.accounts.get(inter.id).balanceCents).toBe(10000)
    expect(s.accounts.get(cash.id).balanceCents).toBe(20000)
    expect(s.accounts.summary().availableCents).toBe(100000) // total não muda
    expect(s.movements.summary(DEC)).toMatchObject({ incomeCents: 0, expenseCents: 0 })

    s.transfers.update(saque, { fromAccountId: inter.id, toAccountId: cash.id, amountCents: 5000, date: '2026-12-06' })
    expect(s.accounts.get(inter.id).balanceCents).toBe(25000)
    s.transfers.delete(saque)
    expect(s.accounts.get(cash.id).balanceCents).toBe(0)
  })

  it('não permite transferir de/para benefícios nem para a mesma conta', () => {
    const s = setup()
    const bank = s.accounts.create(account({ initialBalanceCents: 10000 }))
    const va = s.accounts.create(account({ name: 'VA', type: 'vale_alimentacao', initialBalanceCents: 50000 }))
    const vr = s.accounts.create(account({ name: 'VR', type: 'vale_refeicao', initialBalanceCents: 50000 }))
    const t = (from: number, to: number) => () =>
      s.transfers.create({ fromAccountId: from, toAccountId: to, amountCents: 100, date: '2026-12-05' })
    expect(t(bank.id, va.id)).toThrow(/benefício/)
    expect(t(va.id, bank.id)).toThrow(/benefício/)
    expect(t(va.id, vr.id)).toThrow(/benefício/)
    expect(t(bank.id, bank.id)).toThrow(/diferentes/)
  })

  it('não permite sacar mais dinheiro físico do que existe', () => {
    const s = setup()
    const bank = s.accounts.create(account({ initialBalanceCents: 0 }))
    const cash = s.accounts.create(account({ name: 'Carteira', type: 'dinheiro', initialBalanceCents: 1000 }))
    expect(() =>
      s.transfers.create({ fromAccountId: cash.id, toAccountId: bank.id, amountCents: 2000, date: '2026-12-05' })
    ).toThrow(/Saldo insuficiente/)
  })
})

describe('Vale-alimentação e vale-refeição', () => {
  it('compras com VA reduzem apenas o benefício, nunca o saldo bancário', () => {
    const s = setup()
    const bank = s.accounts.create(account({ initialBalanceCents: 100000 }))
    const va = s.accounts.create(account({ name: 'VA', type: 'vale_alimentacao', initialBalanceCents: 60000 }))
    s.transactions.create(
      expense(s.categoryId('Supermercado'), va.id, { amountCents: 25000, merchant: 'Mercado X', paymentMethod: 'pix' })
    )
    expect(s.accounts.get(va.id).balanceCents).toBe(35000)
    expect(s.accounts.get(bank.id).balanceCents).toBe(100000)

    const sum = s.movements.summary(DEC)
    expect(sum.expenseCents).toBe(0) // não é despesa bancária
    expect(sum.benefitExpenseCents).toBe(25000) // aparece no consumo de benefícios
    const row = s.movements.list({ ...DEC, accountId: va.id })[0]!
    expect(row.source === 'transacao' && row.paymentMethod).toBe('beneficio')
  })

  it('créditos de VA/VR não são receita nem salário', () => {
    const s = setup()
    const vr = s.accounts.create(account({ name: 'VR', type: 'vale_refeicao', initialBalanceCents: 0, monthlyCreditCents: 70000, creditDay: 5 }))
    s.transactions.createBenefitCredit({ accountId: vr.id, amountCents: 70000, date: '2026-12-05' })
    expect(s.accounts.get(vr.id).balanceCents).toBe(70000)
    expect(s.movements.summary(DEC).incomeCents).toBe(0)
    expect(s.accounts.summary().availableCents).toBe(0)
    expect(s.accounts.summary().benefitCents).toBe(70000)
  })

  it('não aceita receita em benefício nem crédito de benefício em banco', () => {
    const s = setup()
    const bank = s.accounts.create(account())
    const va = s.accounts.create(account({ name: 'VA', type: 'vale_alimentacao' }))
    expect(() => s.transactions.create(income(s.categoryId('Salário'), va.id))).toThrow(/Registrar crédito/)
    expect(() => s.transactions.createBenefitCredit({ accountId: bank.id, amountCents: 100, date: '2026-12-05' })).toThrow(
      /VA, VR/
    )
  })

  it('saldo do benefício não fica negativo', () => {
    const s = setup()
    const va = s.accounts.create(account({ name: 'VA', type: 'vale_alimentacao', initialBalanceCents: 1000 }))
    expect(() => s.transactions.create(expense(s.categoryId('Padaria'), va.id, { amountCents: 1500 }))).toThrow(
      /Saldo insuficiente/
    )
    // Excluir um crédito já consumido também é bloqueado.
    const credit = s.transactions.createBenefitCredit({ accountId: va.id, amountCents: 5000, date: '2026-12-05' })
    s.transactions.create(expense(s.categoryId('Padaria'), va.id, { amountCents: 5500 }))
    expect(() => s.transactions.delete(credit)).toThrow(/Saldo insuficiente/)
    expect(s.accounts.get(va.id).balanceCents).toBe(500)
  })

  it('compras com benefício são sempre efetivadas', () => {
    const s = setup()
    const va = s.accounts.create(account({ name: 'VA', type: 'vale_alimentacao', initialBalanceCents: 1000 }))
    expect(() => s.transactions.create(expense(s.categoryId('Padaria'), va.id, { status: 'pendente' }))).toThrow(/momento do uso/)
  })

  it('informa quando o crédito do mês ainda não foi registrado', () => {
    const s = setup('2026-12-11')
    const va = s.accounts.create(account({ name: 'VA', type: 'vale_alimentacao', monthlyCreditCents: 80000, creditDay: 5 }))
    const vr = s.accounts.create(account({ name: 'VR', type: 'vale_refeicao', monthlyCreditCents: 50000, creditDay: 20 }))
    let status = s.benefits.status()
    expect(status.find((b) => b.accountId === va.id)).toMatchObject({ creditedThisMonth: false, creditDue: true })
    expect(status.find((b) => b.accountId === vr.id)).toMatchObject({ creditDue: false })

    s.transactions.createBenefitCredit({ accountId: va.id, amountCents: 80000, date: '2026-12-05' })
    s.transactions.create(expense(s.categoryId('Restaurantes'), va.id, { amountCents: 4500 }))
    status = s.benefits.status()
    expect(status.find((b) => b.accountId === va.id)).toMatchObject({
      creditedThisMonth: true,
      creditDue: false,
      monthCreditCents: 80000,
      monthConsumptionCents: 4500
    })
  })
})

describe('Histórico unificado', () => {
  it('lista lançamentos e transferências com filtros', () => {
    const s = setup()
    const a = s.accounts.create(account({ name: 'Nubank', initialBalanceCents: 100000 }))
    const b = s.accounts.create(account({ name: 'Inter', type: 'corrente' }))
    s.transactions.create(income(s.categoryId('Salário'), a.id, { description: 'Salário dezembro', date: '2026-12-05' }))
    s.transactions.create(expense(s.categoryId('Mercado'), a.id, { description: 'Compras do mês', date: '2026-12-06' }))
    s.transactions.create(expense(s.categoryId('Lazer'), a.id, { description: 'Cinema', date: '2026-11-30', status: 'pendente', accountId: null }))
    s.transfers.create({ fromAccountId: a.id, toAccountId: b.id, amountCents: 100, date: '2026-12-07', description: 'Reserva' })

    expect(s.movements.list(DEC).map((r) => r.kind)).toEqual(['transferencia', 'despesa', 'receita'])
    expect(s.movements.list({ ...DEC, types: ['despesa'] })).toHaveLength(1)
    expect(s.movements.list({ ...DEC, types: ['transferencia'] })).toHaveLength(1)
    expect(s.movements.list({ ...DEC, categoryId: s.categoryId('Mercado') })).toHaveLength(1)
    expect(s.movements.list({ ...DEC, accountId: b.id })).toHaveLength(1)
    expect(s.movements.list({ search: 'cine' })).toHaveLength(1)
    expect(s.movements.list({ search: '100%' })).toHaveLength(0)
    expect(s.movements.list({ status: 'pendente' }).map((r) => (r.source === 'transacao' ? r.description : null))).toEqual(['Cinema'])
  })
})

describe('Categorias', () => {
  it('cria, renomeia e exclui categorias não usadas', () => {
    const s = setup()
    const c = s.categories.create({ name: 'Academia', kind: 'despesa', color: '#22c55e', icon: 'dumbbell' })
    expect(c).toMatchObject({ name: 'Academia', usageCount: 0, isDefault: false })
    const r = s.categories.update(c.id, { name: 'Esportes', kind: 'despesa', color: '#16a34a', icon: 'bike' })
    expect(r).toMatchObject({ name: 'Esportes', color: '#16a34a', icon: 'bike' })
    s.categories.delete(c.id)
    expect(s.categories.list().find((x) => x.id === c.id)).toBeUndefined()
  })

  it('não exclui categoria em uso', () => {
    const s = setup()
    const acc = s.accounts.create(account({ initialBalanceCents: 10000 }))
    s.transactions.create(expense(s.categoryId('Pets'), acc.id))
    expect(() => s.categories.delete(s.categoryId('Pets'))).toThrow(/em uso/)
  })

  it('não permite nomes duplicados no mesmo tipo', () => {
    const s = setup()
    expect(() => s.categories.create({ name: ' mercado ', kind: 'despesa', color: '#22c55e', icon: 'tag' })).toThrow(/Já existe/)
    // Mesmo nome em tipo diferente é permitido.
    expect(s.categories.create({ name: 'Mercado', kind: 'receita', color: '#22c55e', icon: 'tag' }).kind).toBe('receita')
  })

  it('recusa ícone desconhecido', () => {
    const s = setup()
    expect(() => s.categories.create({ name: 'X', kind: 'despesa', color: '#22c55e', icon: 'foguete' as never })).toThrow()
  })

  it('agrupa gastos por categoria separando banco e benefício', () => {
    const s = setup()
    const bank = s.accounts.create(account({ initialBalanceCents: 100000 }))
    const va = s.accounts.create(account({ name: 'VA', type: 'vale_alimentacao', initialBalanceCents: 50000 }))
    const mercado = s.categoryId('Mercado')
    s.transactions.create(expense(mercado, bank.id, { amountCents: 10000 }))
    s.transactions.create(expense(mercado, va.id, { amountCents: 20000 }))
    s.transactions.create(expense(mercado, null, { amountCents: 99999, status: 'pendente' }))
    const sp = s.categories.spending(DEC).find((x) => x.categoryId === mercado)
    expect(sp).toEqual({ categoryId: mercado, conventionalCents: 10000, cardCents: 0, benefitCents: 20000, totalCents: 30000 })
  })
})
