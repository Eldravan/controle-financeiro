import type { Db } from '../db/connection'
import type { AccountNature, PaymentMethod, TransactionKind, TransactionStatus } from '@shared/domain'
import type { MovementFilter, MovementRow, MovementSummary, MovementType } from '@shared/schemas/finance'

type Param = string | number

interface TxRow {
  id: number
  kind: TransactionKind
  description: string
  amount_cents: number
  date: string
  due_date: string | null
  status: TransactionStatus
  payment_method: PaymentMethod | null
  merchant: string | null
  notes: string | null
  category_id: number | null
  category_name: string | null
  category_color: string | null
  category_icon: string | null
  account_id: number | null
  account_name: string | null
  account_color: string | null
  account_nature: AccountNature | null
}

interface TrRow {
  id: number
  description: string | null
  amount_cents: number
  date: string
  from_id: number
  from_name: string
  from_color: string
  from_nature: AccountNature
  to_id: number
  to_name: string
  to_color: string
  to_nature: AccountNature
}

const TX_KINDS = ['receita', 'despesa', 'credito_beneficio', 'ajuste'] as const
const wants = (f: MovementFilter, type: MovementType): boolean => !f.types || f.types.includes(type)

const likeParam = (s: string): string => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`

const sumAmount = (rows: Array<{ amountCents: number }>): number => rows.reduce((sum, row) => sum + row.amountCents, 0)

/** Histórico unificado: lançamentos (receitas, despesas, créditos, ajustes) e transferências. */
export class MovementsRepo {
  constructor(private readonly db: Db) {}

  list(f: MovementFilter): MovementRow[] {
    const rows: MovementRow[] = []
    const txKinds = (f.types ?? ['receita', 'despesa', 'credito_beneficio', 'ajuste']).filter(
      (t): t is TransactionKind => (TX_KINDS as readonly string[]).includes(t)
    )

    if (txKinds.length > 0 && !f.cardId) {
      const where: string[] = [`t.kind IN (${txKinds.map(() => '?').join(', ')})`]
      const params: Param[] = [...txKinds]
      this.applyCommon(where, params, f, 't')
      if (f.status) {
        where.push('t.status = ?')
        params.push(f.status)
      }
      if (f.categoryId) {
        where.push('t.category_id = ?')
        params.push(f.categoryId)
      }
      if (f.accountId) {
        where.push('t.account_id = ?')
        params.push(f.accountId)
      }
      if (f.search) {
        where.push(
          `(t.description LIKE ? ESCAPE '\\' OR t.merchant LIKE ? ESCAPE '\\' OR t.notes LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\')`
        )
        const p = likeParam(f.search)
        params.push(p, p, p, p)
      }
      const txRows = this.db
        .prepare(
          `SELECT t.*, c.name AS category_name, c.color AS category_color, c.icon AS category_icon,
                  a.name AS account_name, a.color AS account_color, a.nature AS account_nature
             FROM transactions t
             LEFT JOIN categories c ON c.id = t.category_id
             LEFT JOIN accounts a ON a.id = t.account_id
            WHERE ${where.join(' AND ')}`
        )
        .all(...params) as unknown as TxRow[]
      for (const r of txRows) {
        rows.push({
          source: 'transacao',
          id: r.id,
          kind: r.kind,
          description: r.description,
          amountCents: r.amount_cents,
          date: r.date,
          dueDate: r.due_date,
          status: r.status,
          paymentMethod: r.payment_method,
          merchant: r.merchant,
          notes: r.notes,
          category:
            r.category_id != null
              ? { id: r.category_id, name: r.category_name!, color: r.category_color!, icon: r.category_icon! }
              : null,
          account:
            r.account_id != null
              ? { id: r.account_id, name: r.account_name!, color: r.account_color!, nature: r.account_nature! }
              : null
        })
      }
    }

    const includeTransfers =
      wants(f, 'transferencia') && !f.categoryId && !f.cardId && f.status !== 'pendente'
    if (includeTransfers) {
      const where: string[] = ['1 = 1']
      const params: Param[] = []
      this.applyCommon(where, params, f, 'tr')
      if (f.accountId) {
        where.push('(tr.from_account_id = ? OR tr.to_account_id = ?)')
        params.push(f.accountId, f.accountId)
      }
      if (f.search) {
        where.push(`(tr.description LIKE ? ESCAPE '\\' OR fa.name LIKE ? ESCAPE '\\' OR ta.name LIKE ? ESCAPE '\\')`)
        const p = likeParam(f.search)
        params.push(p, p, p)
      }
      const trRows = this.db
        .prepare(
          `SELECT tr.id, tr.description, tr.amount_cents, tr.date,
                  fa.id AS from_id, fa.name AS from_name, fa.color AS from_color, fa.nature AS from_nature,
                  ta.id AS to_id, ta.name AS to_name, ta.color AS to_color, ta.nature AS to_nature
             FROM transfers tr
             JOIN accounts fa ON fa.id = tr.from_account_id
             JOIN accounts ta ON ta.id = tr.to_account_id
            WHERE ${where.join(' AND ')}`
        )
        .all(...params) as unknown as TrRow[]
      for (const r of trRows) {
        rows.push({
          source: 'transferencia',
          id: r.id,
          kind: 'transferencia',
          description: r.description,
          amountCents: r.amount_cents,
          date: r.date,
          fromAccount: { id: r.from_id, name: r.from_name, color: r.from_color, nature: r.from_nature },
          toAccount: { id: r.to_id, name: r.to_name, color: r.to_color, nature: r.to_nature }
        })
      }
    }

    if (wants(f, 'cartao') && !f.accountId && f.status !== 'pendente') rows.push(...this.cardRows(f), ...this.creditRows(f))
    if (wants(f, 'pagamento_fatura') && !f.categoryId && f.status !== 'pendente') rows.push(...this.invoicePaymentRows(f))
    if (wants(f, 'pagamento_divida') && !f.categoryId && !f.cardId && f.status !== 'pendente') rows.push(...this.debtPaymentRows(f))
    if (wants(f, 'investimento') && !f.categoryId && !f.cardId && f.status !== 'pendente') rows.push(...this.investmentRows(f))

    // Mais recentes primeiro; empate resolvido pela ordem de cadastro.
    return rows.sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1))
  }

  /**
   * Totais do período. Créditos de benefício, ajustes e transferências não entram
   * em receitas/despesas. Consumo com benefícios é apresentado separadamente.
   */
  summary(f: MovementFilter): MovementSummary {
    const where: string[] = [`t.kind IN ('receita', 'despesa')`]
    const params: Param[] = []
    this.applyCommon(where, params, f, 't')
    if (f.categoryId) {
      where.push('t.category_id = ?')
      params.push(f.categoryId)
    }
    if (f.accountId) {
      where.push('t.account_id = ?')
      params.push(f.accountId)
    }
    if (f.search) {
      where.push(`(t.description LIKE ? ESCAPE '\\' OR t.merchant LIKE ? ESCAPE '\\' OR t.notes LIKE ? ESCAPE '\\')`)
      const p = likeParam(f.search)
      params.push(p, p, p)
    }
    const r = this.db
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN t.kind = 'receita' AND t.status = 'efetivada' THEN t.amount_cents END), 0) AS income,
           COALESCE(SUM(CASE WHEN t.kind = 'despesa' AND t.status = 'efetivada' AND a.nature = 'convencional' THEN t.amount_cents END), 0) AS expense,
           COALESCE(SUM(CASE WHEN t.kind = 'despesa' AND t.status = 'efetivada' AND a.nature = 'beneficio' THEN t.amount_cents END), 0) AS benefit,
           COALESCE(SUM(CASE WHEN t.kind = 'receita' AND t.status = 'pendente' THEN t.amount_cents END), 0) AS pending_income,
           COALESCE(SUM(CASE WHEN t.kind = 'despesa' AND t.status = 'pendente' THEN t.amount_cents END), 0) AS pending_expense,
           COUNT(CASE WHEN t.status = 'pendente' THEN 1 END) AS pending_count
         FROM transactions t
         LEFT JOIN accounts a ON a.id = t.account_id
        WHERE ${where.join(' AND ')}`
      )
      .get(...params) as {
      income: number
      expense: number
      benefit: number
      pending_income: number
      pending_expense: number
      pending_count: number
    }
    const tx = f.cardId ? { income: 0, expense: 0, benefit: 0, pending_income: 0, pending_expense: 0, pending_count: 0 } : r
    const card = f.accountId ? 0 : sumAmount(this.cardRows(f)) - sumAmount(this.creditRows(f))
    const debt =
      f.categoryId || f.cardId ? 0 : this.debtPaymentRows(f).reduce((sum, row) => sum + row.amountCents, 0)
    const inv = f.categoryId || f.cardId ? [] : this.investmentRows(f).filter((row) => row.account !== null)
    const expense = tx.expense + card
    return {
      incomeCents: tx.income,
      expenseCents: expense,
      cashExpenseCents: tx.expense,
      cardExpenseCents: card,
      debtPaymentCents: debt,
      investedCents: inv.filter((row) => row.direction === 'aplicacao').reduce((sum, row) => sum + row.amountCents, 0),
      redeemedCents: inv.filter((row) => row.direction === 'resgate').reduce((sum, row) => sum + row.amountCents, 0),
      benefitExpenseCents: tx.benefit,
      balanceCents: tx.income - expense - debt,
      pendingIncomeCents: tx.pending_income,
      pendingExpenseCents: tx.pending_expense,
      pendingCount: tx.pending_count
    }
  }

  /** Parcelas de cartão cujas faturas vencem no período. */
  private cardRows(f: MovementFilter): Extract<MovementRow, { source: 'cartao' }>[] {
    const where: string[] = ['1 = 1']
    const params: Param[] = []
    this.applyCommon(where, params, f, 'i', 'due_date')
    if (f.cardId) {
      where.push('i.card_id = ?')
      params.push(f.cardId)
    }
    if (f.categoryId) {
      where.push('p.category_id = ?')
      params.push(f.categoryId)
    }
    if (f.search) {
      where.push(
        `(p.description LIKE ? ESCAPE '\\' OR p.notes LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR cc.name LIKE ? ESCAPE '\\')`
      )
      const q = likeParam(f.search)
      params.push(q, q, q, q)
    }
    const rows = this.db
      .prepare(
        `SELECT it.id, it.purchase_id, it.number, it.amount_cents, p.description, p.purchase_date, p.installment_count, p.paid_installments_before,
                i.due_date, i.reference_month, c.id AS category_id, c.name AS category_name, c.color AS category_color,
                c.icon AS category_icon, cc.id AS card_id, cc.name AS card_name, cc.color AS card_color
           FROM installments it
           JOIN credit_card_purchases p ON p.id = it.purchase_id
           JOIN invoices i ON i.id = it.invoice_id
           JOIN credit_cards cc ON cc.id = i.card_id
           JOIN categories c ON c.id = p.category_id
          WHERE ${where.join(' AND ')}`
      )
      .all(...params) as Array<Record<string, string | number>>
    return rows.map((r) => ({
      source: 'cartao',
      id: r.id as number,
      purchaseId: r.purchase_id as number,
      kind: 'cartao',
      description: r.description as string,
      amountCents: r.amount_cents as number,
      date: r.due_date as string,
      purchaseDate: r.purchase_date as string,
      installmentNumber: r.number as number,
      installmentCount: r.installment_count as number,
      paidInstallmentsBefore: r.paid_installments_before as number,
      invoiceMonth: r.reference_month as string,
      category: {
        id: r.category_id as number,
        name: r.category_name as string,
        color: r.category_color as string,
        icon: r.category_icon as string
      },
      card: { id: r.card_id as number, name: r.card_name as string, color: r.card_color as string }
    }))
  }

  /** Estornos de cartão cujas faturas vencem no período. */
  private creditRows(f: MovementFilter): Extract<MovementRow, { source: 'estorno_cartao' }>[] {
    const where: string[] = ['1 = 1']
    const params: Param[] = []
    this.applyCommon(where, params, f, 'i', 'due_date')
    if (f.cardId) {
      where.push('i.card_id = ?')
      params.push(f.cardId)
    }
    if (f.categoryId) {
      where.push('k.category_id = ?')
      params.push(f.categoryId)
    }
    if (f.search) {
      where.push(
        `(k.description LIKE ? ESCAPE '\\' OR k.notes LIKE ? ESCAPE '\\' OR c.name LIKE ? ESCAPE '\\' OR cc.name LIKE ? ESCAPE '\\')`
      )
      const q = likeParam(f.search)
      params.push(q, q, q, q)
    }
    const rows = this.db
      .prepare(
        `SELECT k.id, k.description, k.amount_cents, k.date, k.notes, i.due_date, i.reference_month,
                c.id AS category_id, c.name AS category_name, c.color AS category_color, c.icon AS category_icon,
                cc.id AS card_id, cc.name AS card_name, cc.color AS card_color
           FROM invoice_credits k
           JOIN invoices i ON i.id = k.invoice_id
           JOIN credit_cards cc ON cc.id = i.card_id
           JOIN categories c ON c.id = k.category_id
          WHERE ${where.join(' AND ')}`
      )
      .all(...params) as Array<Record<string, string | number | null>>
    return rows.map((r) => ({
      source: 'estorno_cartao',
      id: r.id as number,
      kind: 'estorno_cartao',
      description: r.description as string,
      amountCents: r.amount_cents as number,
      date: r.due_date as string,
      creditDate: r.date as string,
      invoiceMonth: r.reference_month as string,
      notes: r.notes as string | null,
      category: {
        id: r.category_id as number,
        name: r.category_name as string,
        color: r.category_color as string,
        icon: r.category_icon as string
      },
      card: { id: r.card_id as number, name: r.card_name as string, color: r.card_color as string }
    }))
  }

  private invoicePaymentRows(f: MovementFilter): Extract<MovementRow, { source: 'pagamento_fatura' }>[] {
    const where: string[] = ['1 = 1']
    const params: Param[] = []
    this.applyCommon(where, params, f, 'ip')
    if (f.accountId) {
      where.push('ip.account_id = ?')
      params.push(f.accountId)
    }
    if (f.cardId) {
      where.push('i.card_id = ?')
      params.push(f.cardId)
    }
    if (f.search) {
      where.push(`(cc.name LIKE ? ESCAPE '\\' OR a.name LIKE ? ESCAPE '\\' OR 'pagamento de fatura' LIKE ? ESCAPE '\\')`)
      const q = likeParam(f.search)
      params.push(q, q, q)
    }
    const rows = this.db
      .prepare(
        `SELECT ip.id, ip.amount_cents, ip.date, i.id AS invoice_id, i.reference_month,
                a.id AS account_id, a.name AS account_name, a.color AS account_color, a.nature AS account_nature,
                cc.id AS card_id, cc.name AS card_name, cc.color AS card_color
           FROM invoice_payments ip
           JOIN invoices i ON i.id = ip.invoice_id
           JOIN credit_cards cc ON cc.id = i.card_id
           JOIN accounts a ON a.id = ip.account_id
          WHERE ${where.join(' AND ')}`
      )
      .all(...params) as Array<Record<string, string | number>>
    return rows.map((r) => ({
      source: 'pagamento_fatura',
      id: r.id as number,
      kind: 'pagamento_fatura',
      amountCents: r.amount_cents as number,
      date: r.date as string,
      invoiceId: r.invoice_id as number,
      invoiceMonth: r.reference_month as string,
      account: {
        id: r.account_id as number,
        name: r.account_name as string,
        color: r.account_color as string,
        nature: r.account_nature as AccountNature
      },
      card: { id: r.card_id as number, name: r.card_name as string, color: r.card_color as string }
    }))
  }

  private debtPaymentRows(f: MovementFilter): Extract<MovementRow, { source: 'pagamento_divida' }>[] {
    const where: string[] = ['1 = 1']
    const params: Param[] = []
    this.applyCommon(where, params, f, 'dp')
    if (f.accountId) {
      where.push('dp.account_id = ?')
      params.push(f.accountId)
    }
    if (f.search) {
      where.push(`(d.name LIKE ? ESCAPE '\\' OR d.creditor LIKE ? ESCAPE '\\' OR dp.notes LIKE ? ESCAPE '\\')`)
      const q = likeParam(f.search)
      params.push(q, q, q)
    }
    const rows = this.db
      .prepare(
        `SELECT dp.id, dp.amount_cents, dp.principal_cents, dp.installment_number, dp.date, dp.notes,
                d.id AS debt_id, d.name AS debt_name,
                a.id AS account_id, a.name AS account_name, a.color AS account_color, a.nature AS account_nature
           FROM debt_payments dp
           JOIN debts d ON d.id = dp.debt_id
           LEFT JOIN accounts a ON a.id = dp.account_id
          WHERE ${where.join(' AND ')}`
      )
      .all(...params) as Array<Record<string, string | number | null>>
    return rows.map((r) => ({
      source: 'pagamento_divida',
      id: r.id as number,
      kind: 'pagamento_divida',
      amountCents: r.amount_cents as number,
      principalCents: r.principal_cents as number,
      installmentNumber: r.installment_number as number | null,
      date: r.date as string,
      notes: r.notes as string | null,
      debt: { id: r.debt_id as number, name: r.debt_name as string },
      account:
        r.account_id != null
          ? {
              id: r.account_id as number,
              name: r.account_name as string,
              color: r.account_color as string,
              nature: r.account_nature as AccountNature
            }
          : null
    }))
  }

  private investmentRows(f: MovementFilter): Extract<MovementRow, { source: 'investimento' }>[] {
    const where: string[] = ['1 = 1']
    const params: Param[] = []
    this.applyCommon(where, params, f, 'it')
    if (f.accountId) {
      where.push('it.account_id = ?')
      params.push(f.accountId)
    }
    if (f.search) {
      where.push(`(i.name LIKE ? ESCAPE '\\' OR i.institution LIKE ? ESCAPE '\\' OR it.notes LIKE ? ESCAPE '\\')`)
      const q = likeParam(f.search)
      params.push(q, q, q)
    }
    const rows = this.db
      .prepare(
        `SELECT it.id, it.kind, it.amount_cents, it.date, it.notes, i.id AS investment_id, i.name AS investment_name,
                a.id AS account_id, a.name AS account_name, a.color AS account_color, a.nature AS account_nature
           FROM investment_transactions it
           JOIN investments i ON i.id = it.investment_id
           LEFT JOIN accounts a ON a.id = it.account_id
          WHERE ${where.join(' AND ')}`
      )
      .all(...params) as Array<Record<string, string | number | null>>
    return rows.map((r) => ({
      source: 'investimento',
      id: r.id as number,
      kind: 'investimento',
      direction: r.kind as 'aplicacao' | 'resgate',
      amountCents: r.amount_cents as number,
      date: r.date as string,
      notes: r.notes as string | null,
      investment: { id: r.investment_id as number, name: r.investment_name as string },
      account:
        r.account_id != null
          ? {
              id: r.account_id as number,
              name: r.account_name as string,
              color: r.account_color as string,
              nature: r.account_nature as AccountNature
            }
          : null
    }))
  }

  private applyCommon(where: string[], params: Param[], f: MovementFilter, alias: string, column = 'date'): void {
    if (f.start) {
      where.push(`${alias}.${column} >= ?`)
      params.push(f.start)
    }
    if (f.end) {
      where.push(`${alias}.${column} <= ?`)
      params.push(f.end)
    }
  }
}
