import type { Db } from '../db/connection'
import type { PaymentMethod, TransactionKind, TransactionStatus } from '@shared/domain'

export interface TransactionRecord {
  kind: TransactionKind
  description: string
  amountCents: number
  categoryId: number | null
  accountId: number | null
  date: string
  dueDate: string | null
  paymentMethod: PaymentMethod | null
  status: TransactionStatus
  merchant: string | null
  notes: string | null
}

export interface StoredTransaction extends TransactionRecord {
  id: number
}

interface Row {
  id: number
  kind: TransactionKind
  description: string
  amount_cents: number
  category_id: number | null
  account_id: number | null
  date: string
  due_date: string | null
  payment_method: PaymentMethod | null
  status: TransactionStatus
  merchant: string | null
  notes: string | null
}

export class TransactionsRepo {
  constructor(private readonly db: Db) {}

  find(id: number): StoredTransaction | null {
    const r = this.db.prepare('SELECT * FROM transactions WHERE id = ?').get(id) as unknown as Row | undefined
    if (!r) return null
    return {
      id: r.id,
      kind: r.kind,
      description: r.description,
      amountCents: r.amount_cents,
      categoryId: r.category_id,
      accountId: r.account_id,
      date: r.date,
      dueDate: r.due_date,
      paymentMethod: r.payment_method,
      status: r.status,
      merchant: r.merchant,
      notes: r.notes
    }
  }

  insert(t: TransactionRecord): number {
    const r = this.db
      .prepare(
        `INSERT INTO transactions (kind, description, amount_cents, category_id, account_id, date, due_date, payment_method, status, merchant, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        t.kind,
        t.description,
        t.amountCents,
        t.categoryId,
        t.accountId,
        t.date,
        t.dueDate,
        t.paymentMethod,
        t.status,
        t.merchant,
        t.notes
      )
    return Number(r.lastInsertRowid)
  }

  update(id: number, t: TransactionRecord): void {
    this.db
      .prepare(
        `UPDATE transactions SET kind = ?, description = ?, amount_cents = ?, category_id = ?, account_id = ?, date = ?,
                due_date = ?, payment_method = ?, status = ?, merchant = ?, notes = ?, updated_at = datetime('now')
          WHERE id = ?`
      )
      .run(
        t.kind,
        t.description,
        t.amountCents,
        t.categoryId,
        t.accountId,
        t.date,
        t.dueDate,
        t.paymentMethod,
        t.status,
        t.merchant,
        t.notes,
        id
      )
  }

  delete(id: number): void {
    this.db.prepare('DELETE FROM transactions WHERE id = ?').run(id)
  }
}
