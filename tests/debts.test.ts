import { describe, expect, it } from 'vitest'
import type { DebtInput } from '@shared/schemas/debts'
import { account, setup } from './fixtures'

const debt = (o: Partial<DebtInput> = {}): DebtInput => ({
  name: 'Empréstimo pessoal',
  creditor: 'Banco X',
  originalAmountCents: 1_000_000,
  balanceCents: 600_000,
  balanceDate: '2026-12-01',
  contractDate: '2026-01-10',
  installmentCount: 12,
  installmentCents: 100_000,
  paidInstallmentsBefore: 5,
  ...o
})

describe('Dívidas', () => {
  it('separa o já pago do valor restante e conta parcelas', () => {
    const s = setup()
    const a = s.accounts.create(account({ initialBalanceCents: 300_000 }))
    const d = s.debts.create(debt())
    expect(d).toMatchObject({ currentBalanceCents: 600_000, paidInstallments: 5, remainingInstallments: 7, status: 'ativa' })

    s.debts.pay({ debtId: d.id, accountId: a.id, amountCents: 100_000, principalCents: 90_000, date: '2026-12-10' })
    const after = s.debts.get(d.id)
    expect(after).toMatchObject({
      currentBalanceCents: 510_000,
      totalPaidCents: 100_000,
      interestPaidCents: 10_000,
      paidInstallments: 6,
      remainingInstallments: 6
    })
    expect(s.accounts.get(a.id).balanceCents).toBe(200_000)
    expect(s.debts.payments(d.id)[0]).toMatchObject({ installmentNumber: 6, accountName: 'Nubank' })
  })

  it('pagamento de dívida aparece no histórico e reduz o saldo do período, sem virar despesa', () => {
    const s = setup()
    const a = s.accounts.create(account({ initialBalanceCents: 300_000 }))
    const d = s.debts.create(debt())
    s.debts.pay({ debtId: d.id, accountId: a.id, amountCents: 100_000, date: '2026-12-10' })
    const sum = s.movements.summary({ start: '2026-12-01', end: '2026-12-31' })
    expect(sum).toMatchObject({ expenseCents: 0, debtPaymentCents: 100_000, balanceCents: -100_000 })
    expect(s.movements.list({ types: ['pagamento_divida'] })).toHaveLength(1)
    expect(s.movements.list({ categoryId: s.categoryId('Mercado') })).toHaveLength(0)
  })

  it('quita automaticamente quando o saldo chega a zero e bloqueia novos pagamentos', () => {
    const s = setup()
    const d = s.debts.create(debt({ balanceCents: 50_000, installmentCount: null, installmentCents: null, paidInstallmentsBefore: 0 }))
    expect(() => s.debts.pay({ debtId: d.id, amountCents: 60_000, principalCents: 60_000, date: '2026-12-10' })).toThrow(/maior que o saldo devedor/)
    s.debts.pay({ debtId: d.id, amountCents: 55_000, date: '2026-12-10' }) // 50.000 abate + 5.000 de juros
    const q = s.debts.get(d.id)
    expect(q).toMatchObject({ status: 'quitada', currentBalanceCents: 0, interestPaidCents: 5_000 })
    expect(() => s.debts.pay({ debtId: d.id, amountCents: 1, date: '2026-12-11' })).toThrow(/quitada/)
  })

  it('atualizar o saldo devedor descarta abatimentos anteriores', () => {
    const s = setup()
    const d = s.debts.create(debt())
    s.debts.pay({ debtId: d.id, amountCents: 100_000, date: '2026-12-05' })
    expect(s.debts.get(d.id).currentBalanceCents).toBe(500_000)
    s.debts.setBalance({ id: d.id, balanceCents: 520_000, date: '2026-12-11' }) // banco informou juros
    expect(s.debts.get(d.id).currentBalanceCents).toBe(520_000)
    s.debts.pay({ debtId: d.id, amountCents: 20_000, date: '2026-12-11' })
    expect(s.debts.get(d.id).currentBalanceCents).toBe(500_000)
  })

  it('não paga com VA/VR, respeita saldo de espécie e desfaz ao excluir pagamento', () => {
    const s = setup()
    const va = s.accounts.create(account({ name: 'VA', type: 'vale_alimentacao', initialBalanceCents: 100_000, monthlyCreditCents: 80_000, creditDay: 5 }))
    const cash = s.accounts.create(account({ name: 'Carteira', type: 'carteira', initialBalanceCents: 10_000 }))
    const d = s.debts.create(debt())
    expect(() => s.debts.pay({ debtId: d.id, accountId: va.id, amountCents: 100, date: '2026-12-10' })).toThrow(/VA\/VR/)
    expect(() => s.debts.pay({ debtId: d.id, accountId: cash.id, amountCents: 20_000, date: '2026-12-10' })).toThrow(/Saldo insuficiente/)
    expect(s.debts.get(d.id).paymentCount).toBe(0)

    const pid = s.debts.pay({ debtId: d.id, accountId: cash.id, amountCents: 10_000, date: '2026-12-10' })
    expect(s.accounts.get(cash.id).balanceCents).toBe(0)
    s.debts.deletePayment(pid)
    expect(s.accounts.get(cash.id).balanceCents).toBe(10_000)
    expect(s.debts.get(d.id).currentBalanceCents).toBe(600_000)
  })

  it('resumo soma dívidas abertas e o que falta pagar nos cartões', () => {
    const s = setup()
    s.debts.create(debt())
    s.debts.create(debt({ name: 'Financiamento', balanceCents: 0, installmentCount: null, installmentCents: null, paidInstallmentsBefore: 0 }))
    const c = s.cards.create({ name: 'Inter', limitCents: 100_000, closingDay: 3, dueDay: 10, color: '#f97316' })
    s.cards.createPurchase({ cardId: c.id, description: 'TV', totalCents: 40_000, categoryId: s.categoryId('Tecnologia'), purchaseDate: '2026-12-05', installmentCount: 4 })
    const sum = s.debts.summary(s.cards.totalOpenCents())
    expect(sum).toEqual({
      totalDebtCents: 600_000,
      totalPaidCents: 0,
      monthlyCommitmentCents: 100_000,
      cardsOpenCents: 40_000,
      totalObligationsCents: 640_000
    })
  })

  it('valida parcelas e datas e exclui a dívida com seus pagamentos', () => {
    const s = setup()
    expect(() => s.debts.create(debt({ installmentCents: null }))).toThrow(/juntos/)
    expect(() => s.debts.create(debt({ paidInstallmentsBefore: 13 }))).toThrow(/não podem passar/)
    expect(() => s.debts.create(debt({ dueDate: '2025-01-01' }))).toThrow(/anterior/)
    const a = s.accounts.create(account({ initialBalanceCents: 300_000 }))
    const d = s.debts.create(debt())
    s.debts.pay({ debtId: d.id, accountId: a.id, amountCents: 100_000, date: '2026-12-10' })
    s.debts.delete(d.id)
    expect(s.debts.list()).toHaveLength(0)
    expect(s.accounts.get(a.id).balanceCents).toBe(300_000)
  })
})
