import { describe, expect, it } from 'vitest'
import type { StatementAnalysis, StatementRow } from '@shared/schemas/statement'
import { applyChoice, initialChoices, isComplete, toImport } from '../src/renderer/src/features/importar/choices'

const row = (id: string, o: Partial<StatementRow> = {}): StatementRow => ({
  id, date: '2026-12-01', description: 'Loja', bankText: 'Loja', amountCents: -1_000, installment: null, status: 'novo', message: null,
  types: ['despesa', 'transferencia'], type: 'despesa', suggestion: null, pendingId: null, invoiceId: null, purchaseId: null, merchantKey: 'loja', ...o
})

describe('Escolhas da prévia', () => {
  it('repetidos vêm desmarcados e o que não entra não tem escolha', () => {
    const c = initialChoices([row('1'), row('2', { status: 'possivel_repetido' }), row('3', { status: 'bloqueado' })])
    expect([...c].map(([id, x]) => [id, x.include])).toEqual([['1', true], ['2', false]])
    expect(isComplete(c.get('1')!)).toBe(false)
  })

  it('a categoria vale para a loja toda, menos onde o usuário já mexeu, entradas e loja que vende de tudo', () => {
    const market = { merchantKey: 'mercado', suggestion: { categoryId: 9, source: 'lista' as const, review: true } }
    const rows = [row('1'), row('2'), row('3'), row('4', { merchantKey: 'outra' }), row('5', { amountCents: 500, type: 'receita', types: ['receita'] }), row('6', market), row('7', market)]
    let c = applyChoice(rows, initialChoices(rows), '3', { categoryId: 5 })
    c = applyChoice(rows, c, '1', { include: false })
    c = applyChoice(rows, c, '1', { categoryId: 7 })
    c = applyChoice(rows, c, '6', { categoryId: 8 })
    expect(rows.map((r) => c.get(r.id)!.categoryId)).toEqual([7, 7, 5, null, null, 8, 9])
    expect(rows.map((r) => c.get(r.id)!.include)).toEqual([false, true, true, true, true, true, true])
  })

  it('manda só escolhas, sem categoria onde ela não vale', () => {
    const rows = [row('1', { suggestion: { categoryId: 3, source: 'lista', review: false } }), row('2', { merchantKey: 'x' })]
    let c = applyChoice(rows, initialChoices(rows), '1', { type: 'transferencia' })
    expect(isComplete(c.get('1')!)).toBe(false)
    c = applyChoice(rows, c, '1', { otherAccountId: 4 })
    c = applyChoice(rows, c, '2', { include: false })
    expect(toImport({ token: 't', rows } as StatementAnalysis, c, null, false).rows).toEqual([
      { id: '1', type: 'transferencia', categoryId: null, otherAccountId: 4, invoiceId: null, investmentId: null, pendingId: null }
    ])
  })
})
