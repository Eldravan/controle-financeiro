import { transaction, type Db } from '../db/connection'
import type { CategoryKind } from '@shared/domain'
import type { CategorySpending, CategoryView, Period } from '@shared/schemas/finance'

interface Row {
  id: number
  name: string
  kind: CategoryKind
  color: string
  icon: string
  food: number
  is_default: number
  usage_count: number
}

export interface CategoryRecord {
  name: string
  kind: CategoryKind
  color: string
  icon: string
  food: boolean
}

const SELECT = `
  SELECT c.*,
         (SELECT COUNT(*) FROM transactions t WHERE t.category_id = c.id)
       + (SELECT COUNT(*) FROM credit_card_purchases p WHERE p.category_id = c.id)
       + (SELECT COUNT(*) FROM invoice_credits k WHERE k.category_id = c.id) AS usage_count
    FROM categories c`

const collator = new Intl.Collator('pt-BR', { sensitivity: 'base' })

const toView = (r: Row): CategoryView => ({
  id: r.id,
  name: r.name,
  kind: r.kind,
  color: r.color,
  icon: r.icon,
  food: r.food === 1,
  isDefault: r.is_default === 1,
  usageCount: r.usage_count
})

export class CategoriesRepo {
  constructor(private readonly db: Db) {}

  list(): CategoryView[] {
    const rows = this.db.prepare(SELECT).all() as unknown as Row[]
    return rows.map(toView).sort((a, b) => collator.compare(a.name, b.name))
  }

  find(id: number): CategoryView | null {
    const r = this.db.prepare(`${SELECT} WHERE c.id = ?`).get(id) as unknown as Row | undefined
    return r ? toView(r) : null
  }

  findByName(name: string, kind: CategoryKind): CategoryView | null {
    const r = this.db
      .prepare(`${SELECT} WHERE lower(trim(c.name)) = lower(trim(?)) AND c.kind = ?`)
      .get(name, kind) as unknown as Row | undefined
    return r ? toView(r) : null
  }

  insert(c: CategoryRecord): number {
    const r = this.db
      .prepare('INSERT INTO categories (name, kind, color, icon, food) VALUES (?, ?, ?, ?, ?)')
      .run(c.name, c.kind, c.color, c.icon, c.food ? 1 : 0)
    return Number(r.lastInsertRowid)
  }

  update(id: number, c: CategoryRecord): void {
    this.db
      .prepare(
        `UPDATE categories SET name = ?, kind = ?, color = ?, icon = ?, food = ?, updated_at = datetime('now') WHERE id = ?`
      )
      .run(c.name, c.kind, c.color, c.icon, c.food ? 1 : 0, id)
  }

  delete(id: number): void {
    transaction(this.db, () => {
      this.db.prepare('DELETE FROM budget_categories WHERE category_id = ?').run(id)
      this.db.prepare('DELETE FROM categories WHERE id = ?').run(id)
    })
  }

  /** Despesas efetivadas por categoria no período, separando dinheiro convencional e benefícios. */
  spending(period: Period): CategorySpending[] {
    const rows = this.db
      .prepare(
        `SELECT category_id, SUM(conv) AS conv, SUM(benefit) AS benefit, SUM(card) AS card FROM (
           SELECT t.category_id AS category_id,
                  CASE WHEN a.nature = 'convencional' THEN t.amount_cents ELSE 0 END AS conv,
                  CASE WHEN a.nature = 'beneficio' THEN t.amount_cents ELSE 0 END AS benefit,
                  0 AS card
             FROM transactions t
             JOIN accounts a ON a.id = t.account_id
            WHERE t.kind = 'despesa' AND t.status = 'efetivada' AND t.date BETWEEN ? AND ?
           UNION ALL
           SELECT p.category_id, 0, 0, it.amount_cents
             FROM installments it
             JOIN credit_card_purchases p ON p.id = it.purchase_id
             JOIN invoices i ON i.id = it.invoice_id
            WHERE i.due_date BETWEEN ? AND ?
           UNION ALL
           SELECT k.category_id, 0, 0, -k.amount_cents
             FROM invoice_credits k
             JOIN invoices i ON i.id = k.invoice_id
            WHERE i.due_date BETWEEN ? AND ?
         ) GROUP BY category_id`
      )
      .all(period.start, period.end, period.start, period.end, period.start, period.end) as Array<{
      category_id: number
      conv: number
      benefit: number
      card: number
    }>
    return rows
      .map((r) => ({
        categoryId: r.category_id,
        conventionalCents: r.conv,
        cardCents: r.card,
        benefitCents: r.benefit,
        totalCents: r.conv + r.card + r.benefit
      }))
      .sort((a, b) => b.totalCents - a.totalCents)
  }
}
