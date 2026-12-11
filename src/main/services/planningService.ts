import { addMonths, financialPeriod } from '@shared/date'
import { DomainError } from '@shared/errors'
import {
  budgetInputSchema,
  budgetState,
  type BudgetCategoryView,
  type BudgetInput,
  type BudgetView
} from '@shared/schemas/planning'
import { transaction, type Db } from '../db/connection'
import { CategoriesRepo } from '../repositories/categoriesRepo'
import { MovementsRepo } from '../repositories/movementsRepo'
import type { SettingsService } from './settingsService'

interface BudgetRow {
  id: number
  total_limit_cents: number | null
  savings_goal_cents: number | null
  investment_goal_cents: number | null
}

/**
 * Planejamento mensal: limite total, limites por categoria e metas.
 * O realizado vem sempre dos lançamentos do mês financeiro (nada é duplicado):
 * despesas = dinheiro convencional + parcelas de cartão com vencimento no mês;
 * consumo de VA/VR é mostrado à parte e não consome os limites.
 */
export class PlanningService {
  private readonly movements: MovementsRepo
  private readonly categories: CategoriesRepo

  constructor(
    private readonly db: Db,
    private readonly today: () => string,
    private readonly settings: SettingsService
  ) {
    this.movements = new MovementsRepo(db)
    this.categories = new CategoriesRepo(db)
  }

  period(month: string): { start: string; end: string } {
    return financialPeriod(month, this.settings.get().monthStartDay)
  }

  get(month: string): BudgetView {
    const { start, end } = this.period(month)
    const row = this.row(month)
    const limits = new Map<number, number>()
    if (row) {
      for (const l of this.db.prepare('SELECT category_id, limit_cents FROM budget_categories WHERE budget_id = ?').all(row.id) as Array<{
        category_id: number
        limit_cents: number
      }>)
        limits.set(l.category_id, l.limit_cents)
    }

    const summary = this.movements.summary({ start, end })
    const spending = new Map(this.categories.spending({ start, end }).map((s) => [s.categoryId, s]))
    const categories: BudgetCategoryView[] = this.categories
      .list()
      .filter((c) => c.kind === 'despesa' && (limits.has(c.id) || spending.has(c.id)))
      .map((c) => {
        const s = spending.get(c.id)
        const spent = s ? s.conventionalCents + s.cardCents : 0
        const limit = limits.get(c.id) ?? null
        return {
          categoryId: c.id,
          name: c.name,
          color: c.color,
          icon: c.icon,
          limitCents: limit,
          spentCents: spent,
          benefitCents: s?.benefitCents ?? 0,
          percent: limit == null ? null : limit === 0 ? (spent > 0 ? 100 : 0) : (spent * 100) / limit,
          state: limit == null ? null : budgetState(spent, limit)
        }
      })
      .filter((c) => c.limitCents != null || c.spentCents > 0 || c.benefitCents > 0)
      .sort((a, b) => (a.limitCents == null) !== (b.limitCents == null) ? (a.limitCents == null ? 1 : -1) : b.spentCents - a.spentCents)

    const today = this.today()
    const totalDays = dayDiff(start, end) + 1
    const elapsed = today < start ? 0 : today > end ? 1 : (dayDiff(start, today) + 1) / totalDays
    const total = row?.total_limit_cents ?? null

    return {
      month,
      start,
      end,
      exists: row !== null,
      previousExists: this.row(addMonths(month, -1)) !== null,
      totalLimitCents: total,
      savingsGoalCents: row?.savings_goal_cents ?? null,
      investmentGoalCents: row?.investment_goal_cents ?? null,
      incomeCents: summary.incomeCents,
      spentCents: summary.expenseCents,
      benefitSpentCents: summary.benefitExpenseCents,
      debtPaymentCents: summary.debtPaymentCents,
      savedCents: summary.balanceCents,
      investedCents: summary.investedCents - summary.redeemedCents,
      pendingExpenseCents: summary.pendingExpenseCents,
      totalState: total == null ? null : budgetState(summary.expenseCents, total),
      categories,
      elapsed
    }
  }

  save(input: BudgetInput): BudgetView {
    const data = budgetInputSchema.parse(input)
    const valid = new Set(this.categories.list().filter((c) => c.kind === 'despesa').map((c) => c.id))
    for (const l of data.categoryLimits) {
      if (!valid.has(l.categoryId)) throw new DomainError('Os limites só podem ser definidos para categorias de despesa.')
    }
    if (data.totalLimitCents != null) {
      const sum = data.categoryLimits.reduce((s, l) => s + l.limitCents, 0)
      if (sum > data.totalLimitCents) {
        throw new DomainError('A soma dos limites por categoria passa do limite total do mês. Aumente o limite total ou reduza as categorias.')
      }
    }
    transaction(this.db, () => {
      const existing = this.row(data.month)
      let id: number
      if (existing) {
        id = existing.id
        this.db
          .prepare(
            `UPDATE budgets SET total_limit_cents = ?, savings_goal_cents = ?, investment_goal_cents = ?, updated_at = datetime('now') WHERE id = ?`
          )
          .run(data.totalLimitCents, data.savingsGoalCents, data.investmentGoalCents, id)
        this.db.prepare('DELETE FROM budget_categories WHERE budget_id = ?').run(id)
      } else {
        id = Number(
          this.db
            .prepare('INSERT INTO budgets (month, total_limit_cents, savings_goal_cents, investment_goal_cents) VALUES (?, ?, ?, ?)')
            .run(data.month, data.totalLimitCents, data.savingsGoalCents, data.investmentGoalCents).lastInsertRowid
        )
      }
      const ins = this.db.prepare('INSERT INTO budget_categories (budget_id, category_id, limit_cents) VALUES (?, ?, ?)')
      for (const l of data.categoryLimits) ins.run(id, l.categoryId, l.limitCents)
    })
    return this.get(data.month)
  }

  delete(month: string): void {
    this.db.prepare('DELETE FROM budgets WHERE month = ?').run(month)
  }

  /** Copia limites e metas do mês anterior (sobrescreve o planejamento do mês, se houver). */
  copyPrevious(month: string): BudgetView {
    const prev = this.row(addMonths(month, -1))
    if (!prev) throw new DomainError('O mês anterior não tem planejamento para copiar.')
    const limits = this.db.prepare('SELECT category_id, limit_cents FROM budget_categories WHERE budget_id = ?').all(prev.id) as Array<{
      category_id: number
      limit_cents: number
    }>
    return this.save({
      month,
      totalLimitCents: prev.total_limit_cents,
      savingsGoalCents: prev.savings_goal_cents,
      investmentGoalCents: prev.investment_goal_cents,
      categoryLimits: limits.map((l) => ({ categoryId: l.category_id, limitCents: l.limit_cents }))
    })
  }

  private row(month: string): BudgetRow | null {
    return (
      (this.db
        .prepare('SELECT id, total_limit_cents, savings_goal_cents, investment_goal_cents FROM budgets WHERE month = ?')
        .get(month) as BudgetRow | undefined) ?? null
    )
  }
}

function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
}
