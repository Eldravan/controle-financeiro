import { createServices, type Services } from '../src/main/services'
import type { AccountInput, TransactionInput } from '@shared/schemas/finance'
import { createTestDb } from './helpers'

export const TODAY = '2026-12-11'

export function setup(today = TODAY): Services & { categoryId: (name: string) => number } {
  const db = createTestDb()
  const services = createServices(db, { version: 'test', databasePath: ':memory:' }, () => today)
  const categoryId = (name: string): number => {
    const c = services.categories.list().find((x) => x.name === name)
    if (!c) throw new Error(`categoria ${name} não encontrada`)
    return c.id
  }
  return { ...services, categoryId }
}

export const account = (overrides: Partial<AccountInput> = {}): AccountInput => ({
  name: 'Nubank',
  institution: 'Nubank',
  type: 'digital',
  initialBalanceCents: 0,
  initialBalanceDate: '2026-12-01',
  color: '#8b5cf6',
  ...overrides
})

export const expense = (categoryId: number, accountId: number | null, overrides: Partial<TransactionInput> = {}): TransactionInput => ({
  kind: 'despesa',
  description: 'Despesa',
  amountCents: 1000,
  categoryId,
  accountId,
  date: '2026-12-05',
  status: 'efetivada',
  ...overrides
})

export const income = (categoryId: number, accountId: number | null, overrides: Partial<TransactionInput> = {}): TransactionInput => ({
  kind: 'receita',
  description: 'Receita',
  amountCents: 1000,
  categoryId,
  accountId,
  date: '2026-12-05',
  status: 'efetivada',
  ...overrides
})
