import { BANK_ROUNDING_CENTS } from '@shared/cards'
import { addMonths, clampDay, daysInMonth, monthKeyOf, parseMonthKey } from '@shared/date'
import type { Patrimony, PatrimonyPoint } from '@shared/schemas/investments'
import type { Db } from '../db/connection'
import type { AccountService } from './accountService'
import type { CardService } from './cardService'
import type { DebtService } from './debtService'
import type { InvestmentService } from './investmentService'

/**
 * Patrimônio líquido = contas (inclusive VA/VR) + investimentos − dívidas − cartões a pagar.
 * Nada é guardado: tudo é recalculado a partir dos lançamentos.
 */
export class PatrimonyService {
  constructor(
    private readonly db: Db,
    private readonly today: () => string,
    private readonly deps: { accounts: AccountService; investments: InvestmentService; debts: DebtService; cards: CardService }
  ) {}

  current(): Patrimony {
    const acc = this.deps.accounts.summary()
    const investments = this.deps.investments.summary().currentValueCents
    const cards = this.deps.cards.totalOpenCents()
    const debts = this.deps.debts.summary(cards).totalDebtCents
    const assets = acc.availableCents + acc.benefitCents + investments
    const liabilities = debts + cards
    return {
      cashCents: acc.availableCents,
      benefitCents: acc.benefitCents,
      investmentsCents: investments,
      debtsCents: debts,
      cardsCents: cards,
      assetsCents: assets,
      liabilitiesCents: liabilities,
      netWorthCents: assets - liabilities
    }
  }

  /** Evolução mês a mês (fim de cada mês; o mês corrente usa a data de hoje). */
  history(months = 12): PatrimonyPoint[] {
    const today = this.today()
    const current = monthKeyOf(today)
    const points: PatrimonyPoint[] = []
    for (let i = months - 1; i >= 0; i--) {
      const month = addMonths(current, -i)
      const { year, month: m } = parseMonthKey(month)
      points.push(this.pointAt(month, i === 0 ? today : clampDay(year, m, daysInMonth(year, m))))
    }
    return points
  }

  /** Patrimônio em uma data (datas futuras usam hoje). */
  pointAt(month: string, date: string): PatrimonyPoint {
    const d = date > this.today() ? this.today() : date
    const accounts = this.accountsAt(d)
    const investments = this.deps.investments.totalAt(d)
    const liabilities = this.debtsAt(d) + this.cardsAt(d)
    const assets = accounts + investments
    return { month, date: d, assetsCents: assets, liabilitiesCents: liabilities, netWorthCents: assets - liabilities, investmentsCents: investments }
  }

  private accountsAt(date: string): number {
    const r = this.db
      .prepare(
        `SELECT COALESCE(SUM(a.initial_balance_cents + COALESCE((
                  SELECT SUM(m.delta) FROM account_movements m
                   WHERE m.account_id = a.id AND m.date >= a.initial_balance_date AND m.date <= ?), 0)), 0) AS total
           FROM accounts a WHERE a.initial_balance_date <= ?`
      )
      .get(date, date) as { total: number }
    return r.total
  }

  private debtsAt(date: string): number {
    const rows = this.db
      .prepare(
        `SELECT d.balance_cents, d.balance_date,
                COALESCE((SELECT SUM(p.principal_cents) FROM debt_payments p
                           WHERE p.debt_id = d.id AND p.id > d.balance_mark_payment_id AND p.date <= ?), 0) AS paid
           FROM debts d WHERE d.contract_date <= ?`
      )
      .all(date, date) as Array<{ balance_cents: number; balance_date: string; paid: number }>
    // Antes da data do saldo informado não há histórico confiável: usa o saldo informado.
    return rows.reduce((s, r) => s + Math.max(0, r.balance_date <= date ? r.balance_cents - r.paid : r.balance_cents), 0)
  }

  private cardsAt(date: string): number {
    const rows = this.db
      .prepare(
        `SELECT
           COALESCE((SELECT SUM(it.amount_cents) FROM installments it
                       JOIN credit_card_purchases p ON p.id = it.purchase_id
                      WHERE p.card_id = c.id AND p.purchase_date <= ?), 0)
         - COALESCE((SELECT SUM(k.amount_cents) FROM invoice_credits k
                       JOIN invoices i ON i.id = k.invoice_id
                      WHERE i.card_id = c.id AND k.date <= ?), 0)
         - COALESCE((SELECT SUM(ip.amount_cents) FROM invoice_payments ip
                       JOIN invoices i ON i.id = ip.invoice_id
                      WHERE i.card_id = c.id AND ip.date <= ?), 0)
         -- Centavo que o banco arredondou no pagamento: não abate as outras faturas.
         + (SELECT COUNT(*) FROM invoices i
             WHERE i.card_id = c.id
               AND COALESCE((SELECT SUM(amount_cents) FROM invoice_payments WHERE invoice_id = i.id AND date <= ?), 0)
                 - COALESCE((SELECT SUM(amount_cents) FROM installments WHERE invoice_id = i.id), 0)
                 + COALESCE((SELECT SUM(amount_cents) FROM invoice_credits WHERE invoice_id = i.id), 0) = ${BANK_ROUNDING_CENTS}) AS open
           FROM credit_cards c`
      )
      .all(date, date, date, date) as Array<{ open: number }>
    return rows.reduce((s, r) => s + Math.max(0, r.open), 0)
  }
}
