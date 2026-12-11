import type { Db } from '../db/connection'
import { groupOf, type AccountNature, type AccountType } from '@shared/domain'
import type { AccountView } from '@shared/schemas/finance'

interface AccountRow {
  id: number
  name: string
  institution: string | null
  type: AccountType
  nature: AccountNature
  initial_balance_cents: number
  initial_balance_date: string
  color: string
  notes: string | null
  monthly_credit_cents: number | null
  credit_day: number | null
  archived: number
  balance_cents: number
  movement_count: number
}

export interface AccountRecord {
  name: string
  institution: string | null
  type: AccountType
  nature: AccountNature
  initialBalanceCents: number
  initialBalanceDate: string
  color: string
  notes: string | null
  monthlyCreditCents: number | null
  creditDay: number | null
}

const SELECT = `
  SELECT a.*, b.balance_cents,
         (SELECT COUNT(*) FROM account_movements m WHERE m.account_id = a.id)
       + (SELECT COUNT(*) FROM transactions t WHERE t.account_id = a.id AND t.status = 'pendente') AS movement_count
    FROM accounts a
    JOIN account_balances b ON b.account_id = a.id`

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base', numeric: true })

function toView(r: AccountRow): AccountView {
  return {
    id: r.id,
    name: r.name,
    institution: r.institution,
    type: r.type,
    nature: r.nature,
    group: groupOf(r.type, r.nature),
    initialBalanceCents: r.initial_balance_cents,
    initialBalanceDate: r.initial_balance_date,
    color: r.color,
    notes: r.notes,
    monthlyCreditCents: r.monthly_credit_cents,
    creditDay: r.credit_day,
    archived: r.archived === 1,
    balanceCents: r.balance_cents,
    movementCount: r.movement_count
  }
}

export class AccountsRepo {
  constructor(private readonly db: Db) {}

  list(): AccountView[] {
    const rows = this.db.prepare(SELECT).all() as unknown as AccountRow[]
    return rows.map(toView).sort((a, b) => Number(a.archived) - Number(b.archived) || collator.compare(a.name, b.name))
  }

  find(id: number): AccountView | null {
    const row = this.db.prepare(`${SELECT} WHERE a.id = ?`).get(id) as unknown as AccountRow | undefined
    return row ? toView(row) : null
  }

  insert(a: AccountRecord): number {
    const r = this.db
      .prepare(
        `INSERT INTO accounts (name, institution, type, nature, initial_balance_cents, initial_balance_date, color, notes, monthly_credit_cents, credit_day)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        a.name,
        a.institution,
        a.type,
        a.nature,
        a.initialBalanceCents,
        a.initialBalanceDate,
        a.color,
        a.notes,
        a.monthlyCreditCents,
        a.creditDay
      )
    return Number(r.lastInsertRowid)
  }

  update(id: number, a: AccountRecord): void {
    this.db
      .prepare(
        `UPDATE accounts SET name = ?, institution = ?, type = ?, nature = ?, initial_balance_cents = ?, initial_balance_date = ?,
                color = ?, notes = ?, monthly_credit_cents = ?, credit_day = ?, updated_at = datetime('now')
          WHERE id = ?`
      )
      .run(
        a.name,
        a.institution,
        a.type,
        a.nature,
        a.initialBalanceCents,
        a.initialBalanceDate,
        a.color,
        a.notes,
        a.monthlyCreditCents,
        a.creditDay,
        id
      )
  }

  setArchived(id: number, archived: boolean): void {
    this.db.prepare(`UPDATE accounts SET archived = ?, updated_at = datetime('now') WHERE id = ?`).run(archived ? 1 : 0, id)
  }

  delete(id: number): void {
    this.db.prepare('DELETE FROM accounts WHERE id = ?').run(id)
  }

  /** Data da movimentação mais antiga da conta (efetivada ou pendente). */
  earliestMovementDate(id: number): string | null {
    const row = this.db
      .prepare(
        `SELECT MIN(d) AS d FROM (
           SELECT MIN(date) AS d FROM account_movements WHERE account_id = ?
           UNION ALL SELECT MIN(date) FROM transactions WHERE account_id = ?)`
      )
      .get(id, id) as { d: string | null }
    return row.d
  }

  pendingCount(id: number): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) AS n FROM transactions WHERE account_id = ? AND status = 'pendente'`)
      .get(id) as { n: number }
    return row.n
  }
}
