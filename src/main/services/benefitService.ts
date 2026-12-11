import { daysInMonth, monthKeyOf, parseMonthKey } from '@shared/date'
import type { BenefitStatus } from '@shared/schemas/finance'
import type { Db } from '../db/connection'
import { AccountsRepo } from '../repositories/accountsRepo'

/** Situação dos benefícios (VA/VR) no mês corrente. */
export class BenefitService {
  private readonly accounts: AccountsRepo

  constructor(
    private readonly db: Db,
    private readonly today: () => string
  ) {
    this.accounts = new AccountsRepo(db)
  }

  status(): BenefitStatus[] {
    const today = this.today()
    const month = monthKeyOf(today)
    const { year, month: m } = parseMonthKey(month)
    const start = `${month}-01`
    const end = `${month}-${String(daysInMonth(year, m)).padStart(2, '0')}`
    const todayDay = Number(today.slice(8, 10))

    const totals = this.db.prepare(
      `SELECT
         COALESCE(SUM(CASE WHEN kind = 'credito_beneficio' THEN amount_cents END), 0) AS credit,
         COUNT(CASE WHEN kind = 'credito_beneficio' THEN 1 END) AS credit_count,
         COALESCE(SUM(CASE WHEN kind = 'despesa' AND status = 'efetivada' THEN amount_cents END), 0) AS consumption
       FROM transactions WHERE account_id = ? AND date BETWEEN ? AND ?`
    )

    return this.accounts
      .list()
      .filter((a) => a.nature === 'beneficio' && !a.archived)
      .map((a) => {
        const t = totals.get(a.id, start, end) as { credit: number; credit_count: number; consumption: number }
        const credited = t.credit_count > 0
        const dueDay = a.creditDay ? Math.min(a.creditDay, daysInMonth(year, m)) : null
        return {
          accountId: a.id,
          creditedThisMonth: credited,
          creditDue: !credited && dueDay !== null && (a.monthlyCreditCents ?? 0) > 0 && todayDay >= dueDay,
          monthConsumptionCents: t.consumption,
          monthCreditCents: t.credit
        }
      })
  }
}
