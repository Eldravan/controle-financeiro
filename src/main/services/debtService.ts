import { DomainError } from '@shared/errors'
import { formatBRL } from '@shared/money'
import {
  debtBalanceSchema,
  debtInputSchema,
  debtPaymentSchema,
  type DebtInput,
  type DebtPaymentInput,
  type DebtPaymentView,
  type DebtsSummary,
  type DebtView
} from '@shared/schemas/debts'
import { transaction, type Db } from '../db/connection'
import { AccountsRepo } from '../repositories/accountsRepo'
import { assertBalanceRules, requireAccount, requireActive, requireDateOnOrAfterStart } from './guards'

interface DebtRow {
  id: number
  name: string
  creditor: string | null
  original_amount_cents: number
  balance_cents: number
  balance_date: string
  monthly_interest_bp: number | null
  contract_date: string
  due_date: string | null
  installment_count: number | null
  installment_cents: number | null
  paid_installments_before: number
  balance_mark_payment_id: number
  status: 'ativa' | 'renegociada' | 'quitada'
  notes: string | null
}

interface PaymentRow {
  id: number
  debt_id: number
  account_id: number | null
  account_name: string | null
  amount_cents: number
  principal_cents: number
  installment_number: number | null
  date: string
  notes: string | null
}

/**
 * Dívidas e financiamentos.
 *
 * O saldo devedor parte do último valor informado pelo usuário e é reduzido pela parte
 * de principal de cada pagamento registrado depois disso. O pagamento tira dinheiro da
 * conta escolhida (ou de fora do app, sem conta) e não é lançado como despesa comum.
 */
export class DebtService {
  private readonly accounts: AccountsRepo

  constructor(private readonly db: Db) {
    this.accounts = new AccountsRepo(db)
  }

  list(): DebtView[] {
    const rows = this.db.prepare('SELECT * FROM debts').all() as unknown as DebtRow[]
    const order = { ativa: 0, renegociada: 1, quitada: 2 }
    return rows
      .map((r) => this.toView(r))
      .sort((a, b) => order[a.status] - order[b.status] || b.currentBalanceCents - a.currentBalanceCents)
  }

  get(id: number): DebtView {
    return this.toView(this.requireDebt(id))
  }

  summary(cardsOpenCents: number): DebtsSummary {
    const debts = this.list()
    const open = debts.filter((d) => d.status !== 'quitada')
    const totalDebt = open.reduce((s, d) => s + d.currentBalanceCents, 0)
    return {
      totalDebtCents: totalDebt,
      totalPaidCents: debts.reduce((s, d) => s + d.totalPaidCents, 0),
      monthlyCommitmentCents: open.reduce(
        (s, d) => s + (d.installmentCents != null && (d.remainingInstallments ?? 1) > 0 ? d.installmentCents : 0),
        0
      ),
      cardsOpenCents,
      totalObligationsCents: totalDebt + cardsOpenCents
    }
  }

  create(input: DebtInput): DebtView {
    const d = this.validate(input)
    const id = Number(
      this.db
        .prepare(
          `INSERT INTO debts (name, creditor, original_amount_cents, balance_cents, balance_date, monthly_interest_bp,
                              contract_date, due_date, installment_count, installment_cents, paid_installments_before, status, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          d.name,
          d.creditor,
          d.originalAmountCents,
          d.balanceCents,
          d.balanceDate,
          d.monthlyInterestBp,
          d.contractDate,
          d.dueDate,
          d.installmentCount,
          d.installmentCents,
          d.paidInstallmentsBefore,
          d.status,
          d.notes
        ).lastInsertRowid
    )
    return this.get(id)
  }

  /** Atualiza o cadastro. O saldo devedor informado aqui é o saldo de partida (antes dos pagamentos do app). */
  update(id: number, input: DebtInput): DebtView {
    this.requireDebt(id)
    const d = this.validate(input)
    this.db
      .prepare(
        `UPDATE debts SET name = ?, creditor = ?, original_amount_cents = ?, balance_cents = ?, balance_date = ?,
                monthly_interest_bp = ?, contract_date = ?, due_date = ?, installment_count = ?, installment_cents = ?,
                paid_installments_before = ?, status = ?, notes = ?, updated_at = datetime('now')
          WHERE id = ?`
      )
      .run(
        d.name,
        d.creditor,
        d.originalAmountCents,
        d.balanceCents,
        d.balanceDate,
        d.monthlyInterestBp,
        d.contractDate,
        d.dueDate,
        d.installmentCount,
        d.installmentCents,
        d.paidInstallmentsBefore,
        d.status,
        d.notes,
        id
      )
    return this.get(id)
  }

  /** Informa o saldo devedor atual (ex.: extrato do banco com juros). Pagamentos anteriores deixam de abater. */
  setBalance(input: { id: number; balanceCents: number; date: string }): DebtView {
    const data = debtBalanceSchema.parse(input)
    this.requireDebt(data.id)
    const mark = (
      this.db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM debt_payments WHERE debt_id = ?').get(data.id) as { m: number }
    ).m
    this.db
      .prepare(
        `UPDATE debts SET balance_cents = ?, balance_date = ?, balance_mark_payment_id = ?, updated_at = datetime('now') WHERE id = ?`
      )
      .run(data.balanceCents, data.date, mark, data.id)
    return this.get(data.id)
  }

  delete(id: number): void {
    this.requireDebt(id)
    const accountIds = (
      this.db.prepare('SELECT DISTINCT account_id FROM debt_payments WHERE debt_id = ?').all(id) as Array<{ account_id: number | null }>
    ).map((r) => r.account_id)
    transaction(this.db, () => {
      this.db.prepare('DELETE FROM debts WHERE id = ?').run(id)
      assertBalanceRules(this.accounts, accountIds)
    })
  }

  payments(debtId: number): DebtPaymentView[] {
    this.requireDebt(debtId)
    return this.paymentRows(debtId)
      .reverse()
      .map((p) => ({
        id: p.id,
        debtId: p.debt_id,
        accountId: p.account_id,
        accountName: p.account_name,
        amountCents: p.amount_cents,
        principalCents: p.principal_cents,
        installmentNumber: p.installment_number,
        date: p.date,
        notes: p.notes
      }))
  }

  pay(input: DebtPaymentInput): number {
    return this.insertPayment(input, { includedInBalance: false, installmentNumber: undefined })
  }

  /**
   * Pagamento vindo da planilha. Pode trazer o número da parcela e pode ser um
   * pagamento que já estava descontado no saldo devedor informado (includedInBalance):
   * nesse caso ele não abate de novo. Pagamentos "já incluídos" de uma dívida
   * precisam ser registrados antes dos demais.
   */
  importPayment(
    input: DebtPaymentInput,
    opts: { includedInBalance: boolean; installmentNumber: number | null | undefined }
  ): number {
    return this.insertPayment(input, opts)
  }

  private insertPayment(
    input: DebtPaymentInput,
    opts: { includedInBalance: boolean; installmentNumber: number | null | undefined }
  ): number {
    const data = debtPaymentSchema.parse(input)
    const debt = this.get(data.debtId)
    const included = opts.includedInBalance
    if (!included && debt.status === 'quitada') throw new DomainError(`A dívida "${debt.name}" já está quitada.`)

    const principal = data.principalCents ?? (included ? data.amountCents : Math.min(data.amountCents, debt.currentBalanceCents))
    if (principal > data.amountCents) {
      throw new DomainError('A parte que abate o saldo não pode ser maior que o valor pago.')
    }
    if (!included && principal > debt.currentBalanceCents) {
      throw new DomainError(`O abatimento é maior que o saldo devedor atual (${formatBRL(debt.currentBalanceCents)}).`)
    }

    if (data.accountId != null) {
      const account = requireAccount(this.accounts, data.accountId)
      if (account.nature === 'beneficio') throw new DomainError('Dívidas não podem ser pagas com saldo de VA/VR.')
      requireActive(account)
      requireDateOnOrAfterStart(account, data.date)
    }

    let installmentNumber: number | null = null
    if (opts.installmentNumber !== undefined) {
      installmentNumber = opts.installmentNumber
    } else if (debt.installmentCount != null && debt.paidInstallments < debt.installmentCount) {
      installmentNumber = debt.paidInstallments + 1
    }

    return transaction(this.db, () => {
      const id = Number(
        this.db
          .prepare(
            `INSERT INTO debt_payments (debt_id, account_id, amount_cents, principal_cents, installment_number, date, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?)`
          )
          .run(debt.id, data.accountId, data.amountCents, principal, installmentNumber, data.date, data.notes).lastInsertRowid
      )
      if (included) {
        const r = this.requireDebt(debt.id)
        if (this.paymentRows(debt.id).some((p) => p.id > r.balance_mark_payment_id && p.id !== id)) {
          throw new DomainError('Pagamentos já incluídos no saldo devedor precisam vir antes dos outros pagamentos desta dívida.')
        }
        this.db.prepare('UPDATE debts SET balance_mark_payment_id = ? WHERE id = ?').run(id, debt.id)
      }
      assertBalanceRules(this.accounts, [data.accountId])
      return id
    })
  }

  deletePayment(paymentId: number): void {
    const p = this.db.prepare('SELECT * FROM debt_payments WHERE id = ?').get(paymentId) as
      | { id: number; debt_id: number; account_id: number | null }
      | undefined
    if (!p) throw new DomainError('Pagamento não encontrado.')
    transaction(this.db, () => {
      this.db.prepare('DELETE FROM debt_payments WHERE id = ?').run(paymentId)
      assertBalanceRules(this.accounts, [p.account_id])
    })
  }

  /* ------------------------------------------------------------ Internos */

  private paymentRows(debtId: number): PaymentRow[] {
    return this.db
      .prepare(
        `SELECT p.*, a.name AS account_name FROM debt_payments p
           LEFT JOIN accounts a ON a.id = p.account_id
          WHERE p.debt_id = ? ORDER BY p.date, p.id`
      )
      .all(debtId) as unknown as PaymentRow[]
  }

  private toView(r: DebtRow): DebtView {
    const payments = this.paymentRows(r.id)
    let totalPaid = 0
    let principalAfterMark = 0
    let numbered = 0
    for (const p of payments) {
      totalPaid += p.amount_cents
      if (p.id > r.balance_mark_payment_id) principalAfterMark += p.principal_cents
      if (p.installment_number != null) numbered++
    }
    const interestPaid = payments.reduce((s, p) => s + (p.amount_cents - p.principal_cents), 0)
    const current = Math.max(0, r.balance_cents - principalAfterMark)
    const paidInstallments = r.paid_installments_before + numbered
    const storedStatus = r.status === 'renegociada' ? 'renegociada' : 'ativa'
    return {
      id: r.id,
      name: r.name,
      creditor: r.creditor,
      originalAmountCents: r.original_amount_cents,
      balanceCents: r.balance_cents,
      balanceDate: r.balance_date,
      monthlyInterestBp: r.monthly_interest_bp,
      contractDate: r.contract_date,
      dueDate: r.due_date,
      installmentCount: r.installment_count,
      installmentCents: r.installment_cents,
      paidInstallmentsBefore: r.paid_installments_before,
      notes: r.notes,
      status: current === 0 ? 'quitada' : storedStatus,
      storedStatus,
      currentBalanceCents: current,
      totalPaidCents: totalPaid,
      interestPaidCents: interestPaid,
      paidInstallments,
      remainingInstallments: r.installment_count != null ? Math.max(0, r.installment_count - paidInstallments) : null,
      paymentCount: payments.length
    }
  }

  private validate(input: DebtInput) {
    const d = debtInputSchema.parse(input)
    if (d.dueDate && d.dueDate < d.contractDate) {
      throw new DomainError('A data de vencimento não pode ser anterior à data da contratação.')
    }
    if (d.installmentCount != null && d.paidInstallmentsBefore > d.installmentCount) {
      throw new DomainError('As parcelas já pagas não podem passar do total de parcelas.')
    }
    if ((d.installmentCount == null) !== (d.installmentCents == null)) {
      throw new DomainError('Informe a quantidade de parcelas e o valor da parcela juntos (ou deixe os dois em branco).')
    }
    return d
  }

  private requireDebt(id: number): DebtRow {
    const r = this.db.prepare('SELECT * FROM debts WHERE id = ?').get(id) as unknown as DebtRow | undefined
    if (!r) throw new DomainError('Dívida não encontrada.')
    return r
  }
}
