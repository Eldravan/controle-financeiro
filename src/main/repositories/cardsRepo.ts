import { BANK_ROUNDING_CENTS } from '@shared/cards'
import type { Db } from '../db/connection'
import type { InvoiceCreditView, InvoiceItem, InvoicePaymentView } from '@shared/schemas/cards'

export interface CardRow {
  id: number
  name: string
  institution: string | null
  limit_cents: number
  closing_day: number
  due_day: number
  color: string
  notes: string | null
  archived: number
}

export interface InvoiceRow {
  id: number
  card_id: number
  reference_month: string
  closing_date: string
  due_date: string
  /** Valor a pagar: compras − estornos − crédito que veio da fatura anterior (nunca negativo). */
  total_cents: number
  paid_cents: number
  installment_count: number
  /** Soma das parcelas, antes dos estornos. */
  purchases_cents: number
  credits_cents: number
  /** Crédito que sobrou das faturas anteriores e abateu desta. */
  carried_cents: number
}

export interface CreditRecord {
  invoiceId: number
  categoryId: number
  description: string
  amountCents: number
  date: string
  notes: string | null
}

export interface PurchaseRow {
  id: number
  card_id: number
  description: string
  total_cents: number
  category_id: number
  purchase_date: string
  installment_count: number
  first_invoice_month: string
  paid_installments_before: number
  notes: string | null
}

export interface CardRecord {
  name: string
  institution: string | null
  limitCents: number
  closingDay: number
  dueDay: number
  color: string
  notes: string | null
}

export interface PurchaseRecord {
  cardId: number
  description: string
  totalCents: number
  categoryId: number
  purchaseDate: string
  installmentCount: number
  firstInvoiceMonth: string
  paidInstallmentsBefore: number
  notes: string | null
}

const INVOICE_SELECT = `
  SELECT i.*,
         COALESCE((SELECT SUM(amount_cents) FROM installments WHERE invoice_id = i.id), 0) AS purchases_cents,
         COALESCE((SELECT SUM(amount_cents) FROM invoice_credits WHERE invoice_id = i.id), 0) AS credits_cents,
         COALESCE((SELECT SUM(amount_cents) FROM invoice_payments WHERE invoice_id = i.id), 0) AS paid_cents,
         (SELECT COUNT(*) FROM installments WHERE invoice_id = i.id) AS installment_count
    FROM invoices i`

type RawInvoice = Omit<InvoiceRow, 'total_cents' | 'carried_cents'>

/**
 * Total de cada fatura, em ordem de mês. Estornos abatem a fatura em que foram
 * lançados; se sobrar crédito (estorno maior que a fatura, ou estorno numa fatura
 * já paga), a sobra passa para a fatura seguinte.
 */
export function withTotals(rows: RawInvoice[]): InvoiceRow[] {
  let carry = 0
  return rows.map((r) => {
    const net = r.purchases_cents - r.credits_cents
    const total = Math.max(0, net - carry)
    const carried = Math.min(carry, Math.max(0, net))
    // Só sobra crédito por causa de estorno. O centavo que o banco arredondou não é crédito.
    const over = Math.max(0, r.paid_cents - total)
    carry = Math.max(0, carry - net) + (over <= BANK_ROUNDING_CENTS ? 0 : over)
    return { ...r, total_cents: total, carried_cents: carried }
  })
}

/** Persistência de cartões, faturas, compras, parcelas e pagamentos de fatura. */
export class CardsRepo {
  constructor(private readonly db: Db) {}

  /* Cartões */
  listCards(): CardRow[] {
    return this.db.prepare('SELECT * FROM credit_cards').all() as unknown as CardRow[]
  }
  findCard(id: number): CardRow | null {
    return (this.db.prepare('SELECT * FROM credit_cards WHERE id = ?').get(id) as unknown as CardRow | undefined) ?? null
  }
  insertCard(c: CardRecord): number {
    return Number(
      this.db
        .prepare('INSERT INTO credit_cards (name, institution, limit_cents, closing_day, due_day, color, notes) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(c.name, c.institution, c.limitCents, c.closingDay, c.dueDay, c.color, c.notes).lastInsertRowid
    )
  }
  updateCard(id: number, c: CardRecord): void {
    this.db
      .prepare(
        `UPDATE credit_cards SET name = ?, institution = ?, limit_cents = ?, closing_day = ?, due_day = ?, color = ?, notes = ?,
                updated_at = datetime('now') WHERE id = ?`
      )
      .run(c.name, c.institution, c.limitCents, c.closingDay, c.dueDay, c.color, c.notes, id)
  }
  setCardArchived(id: number, archived: boolean): void {
    this.db.prepare(`UPDATE credit_cards SET archived = ?, updated_at = datetime('now') WHERE id = ?`).run(archived ? 1 : 0, id)
  }
  deleteCard(id: number): void {
    this.db.prepare('DELETE FROM invoices WHERE card_id = ?').run(id)
    this.db.prepare('DELETE FROM credit_cards WHERE id = ?').run(id)
  }
  purchaseCount(cardId: number): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM credit_card_purchases WHERE card_id = ?').get(cardId) as { n: number }).n
  }

  /* Faturas */
  listInvoices(cardId: number): InvoiceRow[] {
    return withTotals(
      this.db.prepare(`${INVOICE_SELECT} WHERE i.card_id = ? ORDER BY i.reference_month`).all(cardId) as unknown as RawInvoice[]
    )
  }
  findInvoice(id: number): InvoiceRow | null {
    const row = this.db.prepare('SELECT card_id FROM invoices WHERE id = ?').get(id) as { card_id: number } | undefined
    return row ? (this.listInvoices(row.card_id).find((i) => i.id === id) ?? null) : null
  }
  findInvoiceByMonth(cardId: number, month: string): InvoiceRow | null {
    const row = this.db.prepare('SELECT id FROM invoices WHERE card_id = ? AND reference_month = ?').get(cardId, month) as
      | { id: number }
      | undefined
    return row ? this.findInvoice(row.id) : null
  }
  insertInvoice(cardId: number, month: string, closingDate: string, dueDate: string): number {
    return Number(
      this.db
        .prepare('INSERT INTO invoices (card_id, reference_month, closing_date, due_date) VALUES (?, ?, ?, ?)')
        .run(cardId, month, closingDate, dueDate).lastInsertRowid
    )
  }
  updateInvoiceDates(id: number, closingDate: string, dueDate: string): void {
    this.db
      .prepare(`UPDATE invoices SET closing_date = ?, due_date = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(closingDate, dueDate, id)
  }
  /** Remove faturas sem parcelas, estornos e pagamentos (ficam vazias após editar/excluir compras). */
  deleteEmptyInvoices(cardId: number): void {
    this.db
      .prepare(
        `DELETE FROM invoices WHERE card_id = ?
           AND NOT EXISTS (SELECT 1 FROM installments WHERE invoice_id = invoices.id)
           AND NOT EXISTS (SELECT 1 FROM invoice_credits WHERE invoice_id = invoices.id)
           AND NOT EXISTS (SELECT 1 FROM invoice_payments WHERE invoice_id = invoices.id)`
      )
      .run(cardId)
  }
  invoiceItems(invoiceId: number): InvoiceItem[] {
    const rows = this.db
      .prepare(
        `SELECT it.id AS installment_id, p.id AS purchase_id, p.description, p.purchase_date, it.number, p.installment_count,
                it.amount_cents, c.name AS category_name, c.color AS category_color, c.icon AS category_icon
           FROM installments it
           JOIN credit_card_purchases p ON p.id = it.purchase_id
           JOIN categories c ON c.id = p.category_id
          WHERE it.invoice_id = ?
          ORDER BY p.purchase_date, p.id`
      )
      .all(invoiceId) as Array<Record<string, string | number>>
    return rows.map((r) => ({
      installmentId: r.installment_id as number,
      purchaseId: r.purchase_id as number,
      description: r.description as string,
      purchaseDate: r.purchase_date as string,
      number: r.number as number,
      count: r.installment_count as number,
      amountCents: r.amount_cents as number,
      categoryName: r.category_name as string,
      categoryColor: r.category_color as string,
      categoryIcon: r.category_icon as string
    }))
  }

  /* Compras e parcelas */
  listPurchases(cardId: number): PurchaseRow[] {
    return this.db
      .prepare('SELECT * FROM credit_card_purchases WHERE card_id = ? ORDER BY purchase_date DESC, id DESC')
      .all(cardId) as unknown as PurchaseRow[]
  }
  findPurchase(id: number): PurchaseRow | null {
    return (this.db.prepare('SELECT * FROM credit_card_purchases WHERE id = ?').get(id) as unknown as PurchaseRow | undefined) ?? null
  }
  insertPurchase(p: PurchaseRecord): number {
    return Number(
      this.db
        .prepare(
          `INSERT INTO credit_card_purchases (card_id, description, total_cents, category_id, purchase_date, installment_count, first_invoice_month, paid_installments_before, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(p.cardId, p.description, p.totalCents, p.categoryId, p.purchaseDate, p.installmentCount, p.firstInvoiceMonth, p.paidInstallmentsBefore, p.notes)
        .lastInsertRowid
    )
  }
  updatePurchase(id: number, p: PurchaseRecord): void {
    this.db
      .prepare(
        `UPDATE credit_card_purchases SET card_id = ?, description = ?, total_cents = ?, category_id = ?, purchase_date = ?,
                installment_count = ?, first_invoice_month = ?, paid_installments_before = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`
      )
      .run(p.cardId, p.description, p.totalCents, p.categoryId, p.purchaseDate, p.installmentCount, p.firstInvoiceMonth, p.paidInstallmentsBefore, p.notes, id)
  }
  deletePurchase(id: number): void {
    this.db.prepare('DELETE FROM credit_card_purchases WHERE id = ?').run(id)
  }
  deleteInstallments(purchaseId: number): void {
    this.db.prepare('DELETE FROM installments WHERE purchase_id = ?').run(purchaseId)
  }
  insertInstallment(purchaseId: number, invoiceId: number, number: number, amountCents: number): void {
    this.db
      .prepare('INSERT INTO installments (purchase_id, invoice_id, number, amount_cents) VALUES (?, ?, ?, ?)')
      .run(purchaseId, invoiceId, number, amountCents)
  }
  /** Faturas da compra que já receberam algum pagamento. */
  paidInvoicesOfPurchase(purchaseId: number): number {
    return (
      this.db
        .prepare(
          `SELECT COUNT(DISTINCT it.invoice_id) AS n FROM installments it
            WHERE it.purchase_id = ? AND EXISTS (SELECT 1 FROM invoice_payments ip WHERE ip.invoice_id = it.invoice_id)`
        )
        .get(purchaseId) as { n: number }
    ).n
  }
  purchaseInstallments(purchaseId: number): Array<{ number: number; invoice_id: number; amount_cents: number }> {
    return this.db
      .prepare('SELECT number, invoice_id, amount_cents FROM installments WHERE purchase_id = ? ORDER BY number')
      .all(purchaseId) as Array<{ number: number; invoice_id: number; amount_cents: number }>
  }
  /** Troca o valor da 2ª parcela em diante e acerta o total da compra. */
  setLaterInstallments(purchaseId: number, amountCents: number): void {
    this.db.prepare('UPDATE installments SET amount_cents = ? WHERE purchase_id = ? AND number > 1').run(amountCents, purchaseId)
    this.db
      .prepare(
        `UPDATE credit_card_purchases SET updated_at = datetime('now'),
                total_cents = (SELECT SUM(amount_cents) FROM installments WHERE purchase_id = credit_card_purchases.id) WHERE id = ?`
      )
      .run(purchaseId)
  }

  /* Estornos (créditos na fatura) */
  invoiceCredits(invoiceId: number): InvoiceCreditView[] {
    const rows = this.db
      .prepare(
        `SELECT k.id, k.description, k.amount_cents, k.date, k.notes, k.category_id, c.name AS category_name,
                c.color AS category_color, c.icon AS category_icon
           FROM invoice_credits k JOIN categories c ON c.id = k.category_id
          WHERE k.invoice_id = ? ORDER BY k.date, k.id`
      )
      .all(invoiceId) as Array<Record<string, string | number | null>>
    return rows.map((r) => ({
      id: r.id as number,
      description: r.description as string,
      amountCents: r.amount_cents as number,
      date: r.date as string,
      notes: r.notes as string | null,
      categoryId: r.category_id as number,
      categoryName: r.category_name as string,
      categoryColor: r.category_color as string,
      categoryIcon: r.category_icon as string
    }))
  }
  creditCount(cardId: number): number {
    return (
      this.db
        .prepare('SELECT COUNT(*) AS n FROM invoice_credits k JOIN invoices i ON i.id = k.invoice_id WHERE i.card_id = ?')
        .get(cardId) as { n: number }
    ).n
  }
  findCredit(id: number): { id: number; invoice_id: number } | null {
    return (this.db.prepare('SELECT id, invoice_id FROM invoice_credits WHERE id = ?').get(id) as { id: number; invoice_id: number } | undefined) ?? null
  }
  insertCredit(c: CreditRecord): number {
    return Number(
      this.db
        .prepare('INSERT INTO invoice_credits (invoice_id, category_id, description, amount_cents, date, notes) VALUES (?, ?, ?, ?, ?, ?)')
        .run(c.invoiceId, c.categoryId, c.description, c.amountCents, c.date, c.notes).lastInsertRowid
    )
  }
  deleteCredit(id: number): void {
    this.db.prepare('DELETE FROM invoice_credits WHERE id = ?').run(id)
  }

  /* Pagamentos de fatura */
  invoicePayments(invoiceId: number): InvoicePaymentView[] {
    const rows = this.db
      .prepare(
        `SELECT ip.id, ip.account_id, a.name AS account_name, ip.amount_cents, ip.date
           FROM invoice_payments ip JOIN accounts a ON a.id = ip.account_id
          WHERE ip.invoice_id = ? ORDER BY ip.date, ip.id`
      )
      .all(invoiceId) as Array<{ id: number; account_id: number; account_name: string; amount_cents: number; date: string }>
    return rows.map((r) => ({ id: r.id, accountId: r.account_id, accountName: r.account_name, amountCents: r.amount_cents, date: r.date }))
  }
  findPayment(id: number): { id: number; invoice_id: number; account_id: number; amount_cents: number } | null {
    return (
      (this.db.prepare('SELECT * FROM invoice_payments WHERE id = ?').get(id) as unknown as
        | { id: number; invoice_id: number; account_id: number; amount_cents: number }
        | undefined) ?? null
    )
  }
  insertPayment(invoiceId: number, accountId: number, amountCents: number, date: string): number {
    return Number(
      this.db
        .prepare('INSERT INTO invoice_payments (invoice_id, account_id, amount_cents, date) VALUES (?, ?, ?, ?)')
        .run(invoiceId, accountId, amountCents, date).lastInsertRowid
    )
  }
  deletePayment(id: number): void {
    this.db.prepare('DELETE FROM invoice_payments WHERE id = ?').run(id)
  }
}
