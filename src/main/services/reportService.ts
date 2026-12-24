import { addDays, addMonths, financialMonthOf, financialPeriod } from '@shared/date'
import { DomainError } from '@shared/errors'
import {
  REPORT_MAX_MONTHS,
  reportRangeSchema,
  type Dashboard,
  type MonthTotals,
  type Report,
  type ReportRange,
  type UpcomingItem
} from '@shared/schemas/planning'
import type { Db } from '../db/connection'
import { CategoriesRepo } from '../repositories/categoriesRepo'
import { MovementsRepo } from '../repositories/movementsRepo'
import type { AccountService } from './accountService'
import type { BenefitService } from './benefitService'
import type { CardService } from './cardService'
import type { DebtService } from './debtService'
import type { InvestmentService } from './investmentService'
import type { PatrimonyService } from './patrimonyService'
import type { PlanningService } from './planningService'
import type { SettingsService } from './settingsService'

const pct = (part: number, total: number): number => (total > 0 ? (part * 100) / total : 0)

/** Painel inicial e relatórios. Só leitura: tudo é calculado dos lançamentos. */
export class ReportService {
  private readonly movements: MovementsRepo
  private readonly categories: CategoriesRepo

  constructor(
    private readonly db: Db,
    private readonly today: () => string,
    private readonly deps: {
      settings: SettingsService
      accounts: AccountService
      benefits: BenefitService
      cards: CardService
      debts: DebtService
      investments: InvestmentService
      patrimony: PatrimonyService
      planning: PlanningService
    }
  ) {
    this.movements = new MovementsRepo(db)
    this.categories = new CategoriesRepo(db)
  }

  private period(month: string): { start: string; end: string } {
    return financialPeriod(month, this.deps.settings.get().monthStartDay)
  }

  currentMonth(): string {
    return financialMonthOf(this.today(), this.deps.settings.get().monthStartDay)
  }

  monthTotals(month: string): MonthTotals {
    const { start, end } = this.period(month)
    const s = this.movements.summary({ start, end })
    const credit = this.db
      .prepare(`SELECT COALESCE(SUM(amount_cents), 0) AS total FROM transactions WHERE kind = 'credito_beneficio' AND date BETWEEN ? AND ?`)
      .get(start, end) as { total: number }
    return {
      month,
      start,
      end,
      incomeCents: s.incomeCents,
      expenseCents: s.expenseCents,
      cashExpenseCents: s.cashExpenseCents,
      cardExpenseCents: s.cardExpenseCents,
      benefitExpenseCents: s.benefitExpenseCents,
      benefitCreditCents: credit.total,
      debtPaymentCents: s.debtPaymentCents,
      investedCents: s.investedCents,
      redeemedCents: s.redeemedCents,
      balanceCents: s.balanceCents
    }
  }

  dashboard(month: string): Dashboard {
    const { start, end } = this.period(month)
    const summary = this.movements.summary({ start, end })
    const spending = this.categories.spending({ start, end })
    const names = new Map(this.categories.list().map((c) => [c.id, c]))
    const moneySpent = spending.map((s) => ({ ...s, money: s.conventionalCents + s.cardCents })).filter((s) => s.money > 0)
    const totalMoney = moneySpent.reduce((t, s) => t + s.money, 0)
    const topCategories = moneySpent
      .sort((a, b) => b.money - a.money)
      .slice(0, 6)
      .map((s) => {
        const c = names.get(s.categoryId)
        return { categoryId: s.categoryId, name: c?.name ?? '—', color: c?.color ?? '#64748b', totalCents: s.money, percent: pct(s.money, totalMoney) }
      })

    const accounts = this.deps.accounts.list()
    const status = new Map(this.deps.benefits.status().map((b) => [b.accountId, b]))
    const benefits = accounts
      .filter((a) => a.nature === 'beneficio' && !a.archived)
      .map((a) => ({
        accountId: a.id,
        name: a.name,
        color: a.color,
        balanceCents: a.balanceCents,
        monthConsumptionCents: status.get(a.id)?.monthConsumptionCents ?? 0,
        creditDue: status.get(a.id)?.creditDue ?? false
      }))

    const months: MonthTotals[] = []
    for (let i = 5; i >= 0; i--) months.push(this.monthTotals(addMonths(month, -i)))

    return {
      month,
      start,
      end,
      summary,
      patrimony: this.deps.patrimony.current(),
      budget: this.deps.planning.get(month),
      topCategories,
      upcoming: this.upcoming(),
      months,
      benefits,
      counts: {
        accounts: accounts.filter((a) => !a.archived).length,
        cards: this.deps.cards.list().filter((c) => !c.archived).length,
        debts: this.deps.debts.list().filter((d) => d.status !== 'quitada').length,
        investments: this.deps.investments.list().filter((i) => !i.archived).length
      }
    }
  }

  /** Lançamentos pendentes e faturas a pagar: atrasados e os dos próximos 30 dias. */
  upcoming(): UpcomingItem[] {
    const today = this.today()
    const limit = addDays(today, 30)
    const items: UpcomingItem[] = []
    const pend = this.db
      .prepare(
        `SELECT t.id, t.kind, t.description, t.date, t.amount_cents, c.name AS category, a.name AS account
           FROM transactions t
           LEFT JOIN categories c ON c.id = t.category_id
           LEFT JOIN accounts a ON a.id = t.account_id
          WHERE t.status = 'pendente' AND t.kind IN ('receita', 'despesa') AND t.date <= ?
          ORDER BY t.date, t.id`
      )
      .all(limit) as Array<{ id: number; kind: 'receita' | 'despesa'; description: string; date: string; amount_cents: number; category: string | null; account: string | null }>
    for (const p of pend) {
      items.push({
        key: `t${p.id}`,
        kind: p.kind,
        id: p.id,
        date: p.date,
        description: p.description,
        detail: [p.category, p.account].filter(Boolean).join(' · '),
        amountCents: p.amount_cents,
        overdue: p.date < today
      })
    }
    for (const card of this.deps.cards.list()) {
      for (const inv of this.deps.cards.listInvoices(card.id)) {
        if (inv.remainingCents <= 0 || inv.dueDate > limit) continue
        items.push({
          key: `f${inv.id}`,
          kind: 'fatura',
          id: inv.id,
          date: inv.dueDate,
          description: `Fatura ${card.name}`,
          detail: inv.status === 'aberta' ? 'Ainda aberta: o valor pode aumentar' : inv.paidCents > 0 ? 'Paga em parte' : 'Fechada',
          amountCents: inv.remainingCents,
          overdue: inv.dueDate < today
        })
      }
    }
    return items.sort((a, b) => (a.date === b.date ? a.key.localeCompare(b.key) : a.date < b.date ? -1 : 1))
  }

  report(input: ReportRange): Report {
    const { startMonth, endMonth } = reportRangeSchema.parse(input)
    const monthKeys: string[] = []
    for (let m = startMonth; m <= endMonth; m = addMonths(m, 1)) {
      monthKeys.push(m)
      if (monthKeys.length > REPORT_MAX_MONTHS) throw new DomainError(`Escolha um período de até ${REPORT_MAX_MONTHS} meses.`)
    }
    const months = monthKeys.map((m) => this.monthTotals(m))
    const start = months[0]!.start
    const end = months[months.length - 1]!.end

    const keys = [
      'incomeCents',
      'expenseCents',
      'cashExpenseCents',
      'cardExpenseCents',
      'benefitExpenseCents',
      'benefitCreditCents',
      'debtPaymentCents',
      'investedCents',
      'redeemedCents',
      'balanceCents'
    ] as const
    const totals = Object.fromEntries(keys.map((k) => [k, months.reduce((s, m) => s + m[k], 0)])) as Report['totals']

    const cats = new Map(this.categories.list().map((c) => [c.id, c]))
    const spending = this.categories.spending({ start, end })
    const spendTotal = spending.reduce((s, c) => s + c.totalCents, 0)
    const expenseCategories = spending
      .filter((s) => s.totalCents > 0)
      .map((s) => ({
        ...s,
        name: cats.get(s.categoryId)?.name ?? '—',
        color: cats.get(s.categoryId)?.color ?? '#64748b',
        percent: pct(s.totalCents, spendTotal)
      }))

    const incomeRows = this.db
      .prepare(
        `SELECT category_id, SUM(amount_cents) AS total FROM transactions
          WHERE kind = 'receita' AND status = 'efetivada' AND date BETWEEN ? AND ?
          GROUP BY category_id ORDER BY total DESC`
      )
      .all(start, end) as Array<{ category_id: number; total: number }>
    const incomeTotal = incomeRows.reduce((s, r) => s + r.total, 0)
    const incomeCategories = incomeRows.map((r) => ({
      categoryId: r.category_id,
      name: cats.get(r.category_id)?.name ?? '—',
      color: cats.get(r.category_id)?.color ?? '#64748b',
      totalCents: r.total,
      percent: pct(r.total, incomeTotal)
    }))

    const cardRows = this.db
      .prepare(
        `SELECT c.id, c.name, c.color, SUM(x.amount_cents) AS total
           FROM (SELECT invoice_id, amount_cents FROM installments
                 UNION ALL
                 SELECT invoice_id, -amount_cents FROM invoice_credits) x
           JOIN invoices i ON i.id = x.invoice_id
           JOIN credit_cards c ON c.id = i.card_id
          WHERE i.due_date BETWEEN ? AND ?
          GROUP BY c.id HAVING SUM(x.amount_cents) > 0 ORDER BY total DESC`
      )
      .all(start, end) as Array<{ id: number; name: string; color: string; total: number }>
    const cardTotal = cardRows.reduce((s, r) => s + r.total, 0)
    const cards = cardRows.map((r) => ({ cardId: r.id, name: r.name, color: r.color, totalCents: r.total, percent: pct(r.total, cardTotal) }))

    const today = this.today()
    const netWorth = months.filter((m) => m.start <= today).map((m) => this.deps.patrimony.pointAt(m.month, m.end))

    return { startMonth, endMonth, start, end, months, totals, expenseCategories, incomeCategories, cards, netWorth }
  }
}
