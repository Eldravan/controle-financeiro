import type { Db } from '../db/connection'

export interface TransferRecord {
  fromAccountId: number
  toAccountId: number
  amountCents: number
  date: string
  description: string | null
}

interface Row {
  id: number
  from_account_id: number
  to_account_id: number
  amount_cents: number
  date: string
  description: string | null
}

export class TransfersRepo {
  constructor(private readonly db: Db) {}

  find(id: number): (TransferRecord & { id: number }) | null {
    const r = this.db.prepare('SELECT * FROM transfers WHERE id = ?').get(id) as unknown as Row | undefined
    if (!r) return null
    return {
      id: r.id,
      fromAccountId: r.from_account_id,
      toAccountId: r.to_account_id,
      amountCents: r.amount_cents,
      date: r.date,
      description: r.description
    }
  }

  insert(t: TransferRecord): number {
    const r = this.db
      .prepare('INSERT INTO transfers (from_account_id, to_account_id, amount_cents, date, description) VALUES (?, ?, ?, ?, ?)')
      .run(t.fromAccountId, t.toAccountId, t.amountCents, t.date, t.description)
    return Number(r.lastInsertRowid)
  }

  update(id: number, t: TransferRecord): void {
    this.db
      .prepare(
        `UPDATE transfers SET from_account_id = ?, to_account_id = ?, amount_cents = ?, date = ?, description = ?,
                updated_at = datetime('now') WHERE id = ?`
      )
      .run(t.fromAccountId, t.toAccountId, t.amountCents, t.date, t.description, id)
  }

  delete(id: number): void {
    this.db.prepare('DELETE FROM transfers WHERE id = ?').run(id)
  }
}
