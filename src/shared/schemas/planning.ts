import { z } from 'zod'
import { centsSchema, idSchema, monthKeySchema } from './common'
import type { MovementSummary } from './finance'
import type { Patrimony, PatrimonyPoint } from './investments'

/* ------------------------------------------------------------ Planejamento mensal */

const nonNegative = centsSchema.min(0, { message: 'O valor não pode ser negativo.' })
const optionalLimit = nonNegative.nullable()

export const budgetInputSchema = z
  .object({
    month: monthKeySchema,
    totalLimitCents: optionalLimit,
    savingsGoalCents: optionalLimit,
    investmentGoalCents: optionalLimit,
    categoryLimits: z
      .array(z.object({ categoryId: idSchema, limitCents: nonNegative }).strict())
      .max(200)
      .refine((l) => new Set(l.map((x) => x.categoryId)).size === l.length, { message: 'Categoria repetida no planejamento.' })
  })
  .strict()
export type BudgetInput = z.input<typeof budgetInputSchema>

export const budgetMonthSchema = z.object({ month: monthKeySchema }).strict()

/** ok: abaixo de 80% · alerta: de 80% a 100% · estourado: acima do limite. */
export type BudgetState = 'ok' | 'alerta' | 'estourado'

export const BUDGET_ALERT_PERCENT = 80

export function budgetState(spent: number, limit: number): BudgetState {
  if (spent > limit) return 'estourado'
  if (limit === 0) return spent > 0 ? 'estourado' : 'ok'
  return (spent * 100) / limit >= BUDGET_ALERT_PERCENT ? 'alerta' : 'ok'
}

export interface BudgetCategoryView {
  categoryId: number
  name: string
  color: string
  icon: string
  limitCents: number | null
  /** Gasto com dinheiro e cartão no período (VA/VR à parte). */
  spentCents: number
  benefitCents: number
  percent: number | null
  state: BudgetState | null
}

export interface BudgetView {
  month: string
  start: string
  end: string
  /** Existe planejamento salvo para o mês. */
  exists: boolean
  previousExists: boolean
  totalLimitCents: number | null
  savingsGoalCents: number | null
  investmentGoalCents: number | null
  incomeCents: number
  /** Despesas do mês: dinheiro + parcelas de cartão. */
  spentCents: number
  benefitSpentCents: number
  debtPaymentCents: number
  /** Sobra do mês: receitas − despesas − pagamentos de dívidas. */
  savedCents: number
  /** Aplicações − resgates com dinheiro das contas. */
  investedCents: number
  /** Despesas pendentes com data no mês (ainda não pagas). */
  pendingExpenseCents: number
  totalState: BudgetState | null
  /** Categorias com limite ou com gasto no mês, do maior gasto para o menor. */
  categories: BudgetCategoryView[]
  /** Fração do mês já decorrida (0–1), para comparar ritmo de gasto. */
  elapsed: number
}

/* ------------------------------------------------------------ Dashboard */

export interface UpcomingItem {
  key: string
  kind: 'receita' | 'despesa' | 'fatura'
  id: number
  date: string
  description: string
  detail: string
  amountCents: number
  overdue: boolean
}

export interface MonthTotals {
  month: string
  start: string
  end: string
  incomeCents: number
  expenseCents: number
  cashExpenseCents: number
  cardExpenseCents: number
  benefitExpenseCents: number
  benefitCreditCents: number
  debtPaymentCents: number
  investedCents: number
  redeemedCents: number
  balanceCents: number
}

export interface Dashboard {
  month: string
  start: string
  end: string
  summary: MovementSummary
  patrimony: Patrimony
  budget: BudgetView
  topCategories: Array<{ categoryId: number; name: string; color: string; totalCents: number; percent: number }>
  upcoming: UpcomingItem[]
  months: MonthTotals[]
  benefits: Array<{ accountId: number; name: string; color: string; balanceCents: number; monthConsumptionCents: number; creditDue: boolean }>
  counts: { accounts: number; cards: number; debts: number; investments: number }
}

/* ------------------------------------------------------------ Relatórios */

export const REPORT_MAX_MONTHS = 24

export const reportRangeSchema = z
  .object({ startMonth: monthKeySchema, endMonth: monthKeySchema })
  .strict()
  .refine((r) => r.startMonth <= r.endMonth, { message: 'O mês inicial deve ser anterior ao final.' })
export type ReportRange = z.infer<typeof reportRangeSchema>

export interface ReportCategory {
  categoryId: number
  name: string
  color: string
  conventionalCents: number
  cardCents: number
  benefitCents: number
  totalCents: number
  percent: number
}

export interface Report {
  startMonth: string
  endMonth: string
  start: string
  end: string
  months: MonthTotals[]
  totals: Omit<MonthTotals, 'month' | 'start' | 'end'>
  expenseCategories: ReportCategory[]
  incomeCategories: Array<{ categoryId: number; name: string; color: string; totalCents: number; percent: number }>
  cards: Array<{ cardId: number; name: string; color: string; totalCents: number; percent: number }>
  netWorth: PatrimonyPoint[]
}
