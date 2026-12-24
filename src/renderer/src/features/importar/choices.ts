import type { RowType, StatementAnalysis, StatementImportInput, StatementRow } from '@shared/schemas/statement'

/** O que o usuário escolheu para uma linha da prévia. */
export interface Choice {
  include: boolean
  type: RowType | null
  categoryId: number | null
  otherAccountId: number | null
  invoiceId: number | null
  investmentId: number | null
  /** Alterada pelo usuário: a troca em outra linha da mesma loja não mexe nela. */
  touched: boolean
}

export const TYPE_LABELS: Record<RowType, string> = {
  receita: 'Receita',
  despesa: 'Despesa',
  pagar_pendente: 'Baixar pendente',
  transferencia: 'Entre contas',
  pagamento_fatura: 'Pagar fatura',
  investimento: 'Investimento',
  compra: 'Compra',
  estorno: 'Estorno',
  ajustar_parcela: 'Corrigir parcela'
}

const WITH_CATEGORY: RowType[] = ['receita', 'despesa', 'compra', 'estorno']
export const needsCategory = (type: RowType | null): boolean => type !== null && WITH_CATEGORY.includes(type)

export const canImport = (row: StatementRow): boolean => row.status === 'novo' || row.status === 'possivel_repetido'

export function initialChoices(rows: StatementRow[]): Map<string, Choice> {
  return new Map(
    rows.filter(canImport).map((r) => [
      r.id,
      {
        include: r.status === 'novo',
        type: r.type,
        categoryId: r.suggestion?.categoryId ?? null,
        otherAccountId: null,
        invoiceId: r.invoiceId,
        investmentId: null,
        touched: false
      }
    ])
  )
}

export function isComplete(c: Choice): boolean {
  if (c.type === null) return false
  if (needsCategory(c.type)) return c.categoryId !== null
  if (c.type === 'transferencia') return c.otherAccountId !== null
  if (c.type === 'pagamento_fatura') return c.invoiceId !== null
  if (c.type === 'investimento') return c.investmentId !== null
  return true
}

/**
 * Aplica a escolha na linha e repete nas outras da mesma loja que o usuário ainda
 * não mexeu. Loja que vende de tudo não repete: cada compra pode ser de um tipo.
 */
export function applyChoice(rows: StatementRow[], choices: Map<string, Choice>, id: string, change: Partial<Choice>): Map<string, Choice> {
  const row = rows.find((r) => r.id === id)!
  const current = choices.get(id)!
  const next = new Map(choices)
  next.set(id, { ...current, ...change, touched: current.touched || Object.keys(change).some((k) => k !== 'include') })
  // Marcar, desmarcar e escolher a fatura valem só para a própria linha.
  const { include: _include, invoiceId: _invoice, ...shared } = change
  if (Object.keys(shared).length === 0 || row.merchantKey === '' || row.suggestion?.review) return next
  for (const other of rows) {
    const c = next.get(other.id)
    if (!c || c.touched || other.id === id || other.merchantKey !== row.merchantKey) continue
    // Entrada e saída usam categorias diferentes; compra e estorno, as mesmas.
    if (other.type !== 'estorno' && row.type !== 'estorno' && other.amountCents < 0 !== row.amountCents < 0) continue
    const type = shared.type && other.types.includes(shared.type) ? shared.type : c.type
    if (shared.type && type !== shared.type) continue
    next.set(other.id, { ...c, ...shared, type })
  }
  return next
}

export function toImport(
  analysis: StatementAnalysis,
  choices: Map<string, Choice>,
  typedTotalCents: number | null,
  acceptMismatch: boolean
): StatementImportInput {
  return {
    token: analysis.token,
    typedTotalCents,
    acceptMismatch,
    rows: analysis.rows.flatMap((r) => {
      const c = choices.get(r.id)
      if (!c?.include || c.type === null) return []
      return [
        {
          id: r.id,
          type: c.type,
          categoryId: needsCategory(c.type) ? c.categoryId : null,
          otherAccountId: c.type === 'transferencia' ? c.otherAccountId : null,
          invoiceId: c.type === 'pagamento_fatura' ? c.invoiceId : null,
          investmentId: c.type === 'investimento' ? c.investmentId : null,
          pendingId: c.type === 'pagar_pendente' ? r.pendingId : null
        }
      ]
    })
  }
}
