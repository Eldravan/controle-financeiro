import { DomainError } from '@shared/errors'
import { addMonths, formatDateBR, formatMonthLabel, monthKeyOf } from '@shared/date'
import { formatBRL } from '@shared/money'
import { BANK_ROUNDING_CENTS, installmentPlan, invoiceDates, invoiceMonthForPurchase } from '@shared/cards'
import {
  cardInputSchema,
  invoiceCreditSchema,
  invoicePaymentSchema,
  purchaseInputSchema,
  type CardInput,
  type CardView,
  type InvoiceCreditInput,
  type InvoiceDetail,
  type InvoicePaymentInput,
  type InvoiceView,
  type PurchaseInput,
  type PurchaseView
} from '@shared/schemas/cards'
import { transaction, type Db } from '../db/connection'
import { AccountsRepo } from '../repositories/accountsRepo'
import { CardsRepo, type CardRow, type InvoiceRow, type PurchaseRecord } from '../repositories/cardsRepo'
import { CategoriesRepo } from '../repositories/categoriesRepo'
import { assertBalanceRules, requireAccount, requireActive, requireDateOnOrAfterStart } from './guards'

/**
 * Cartões de crédito.
 *
 * Regras contra dupla contagem:
 *  - A compra é a despesa. Cada parcela é reconhecida no mês da fatura em que é cobrada.
 *  - O pagamento da fatura só tira dinheiro da conta e liquida a obrigação: não é nova despesa.
 *  - O estorno diminui a fatura e a despesa da categoria: não é receita.
 *  - O limite comprometido é tudo o que ainda não foi pago, inclusive parcelas futuras.
 */
export class CardService {
  private readonly repo: CardsRepo
  private readonly accounts: AccountsRepo
  private readonly categories: CategoriesRepo

  constructor(
    private readonly db: Db,
    private readonly today: () => string
  ) {
    this.repo = new CardsRepo(db)
    this.accounts = new AccountsRepo(db)
    this.categories = new CategoriesRepo(db)
  }

  /* ------------------------------------------------------------ Cartões */

  list(): CardView[] {
    return this.repo
      .listCards()
      .map((c) => this.toView(c))
      .sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name, 'pt-BR'))
  }

  get(id: number): CardView {
    return this.toView(this.requireCard(id))
  }

  create(input: CardInput): CardView {
    const data = cardInputSchema.parse(input)
    this.assertUniqueName(data.name, null)
    const id = this.repo.insertCard(data)
    return this.get(id)
  }

  update(id: number, input: CardInput): CardView {
    const current = this.requireCard(id)
    const data = cardInputSchema.parse(input)
    this.assertUniqueName(data.name, id)
    transaction(this.db, () => {
      this.repo.updateCard(id, data)
      if (current.closing_day !== data.closingDay || current.due_day !== data.dueDay) {
        // Faturas ainda sem pagamento passam a seguir o novo calendário.
        for (const inv of this.repo.listInvoices(id)) {
          if (inv.paid_cents > 0) continue
          const d = invoiceDates(inv.reference_month, data.closingDay, data.dueDay)
          this.repo.updateInvoiceDates(inv.id, d.closingDate, d.dueDate)
        }
      }
    })
    return this.get(id)
  }

  setArchived(id: number, archived: boolean): void {
    const card = this.get(id)
    if (archived && card.committedCents > 0) {
      throw new DomainError(
        `O cartão "${card.name}" ainda tem ${formatBRL(card.committedCents)} a pagar. Quite as faturas antes de arquivar.`
      )
    }
    this.repo.setCardArchived(id, archived)
  }

  delete(id: number): void {
    const card = this.get(id)
    if (card.purchaseCount > 0) {
      throw new DomainError(
        `O cartão "${card.name}" tem compras registradas e não pode ser excluído. Você pode arquivá-lo depois de quitar as faturas.`
      )
    }
    if (this.repo.creditCount(id) > 0) {
      throw new DomainError(`O cartão "${card.name}" tem estornos registrados e não pode ser excluído. Exclua os estornos antes.`)
    }
    transaction(this.db, () => this.repo.deleteCard(id))
  }

  /* ------------------------------------------------------------ Compras */

  listPurchases(cardId: number): PurchaseView[] {
    this.requireCard(cardId)
    const cats = new Map(this.categories.list().map((c) => [c.id, c]))
    const invoices = new Map(this.repo.listInvoices(cardId).map((i) => [i.id, i]))
    return this.repo.listPurchases(cardId).map((p) => {
      const cat = cats.get(p.category_id)
      let remainingInstallments = 0
      let remainingCents = 0
      for (const it of this.repo.purchaseInstallments(p.id)) {
        const inv = invoices.get(it.invoice_id)
        if (inv && inv.paid_cents < inv.total_cents) {
          remainingInstallments++
          remainingCents += it.amount_cents
        }
      }
      return {
        id: p.id,
        cardId: p.card_id,
        description: p.description,
        totalCents: p.total_cents,
        categoryId: p.category_id,
        categoryName: cat?.name ?? '—',
        categoryColor: cat?.color ?? '#737373',
        categoryIcon: cat?.icon ?? 'circle-ellipsis',
        purchaseDate: p.purchase_date,
        installmentCount: p.installment_count,
        firstInvoiceMonth: p.first_invoice_month,
        paidInstallmentsBefore: p.paid_installments_before,
        notes: p.notes,
        remainingInstallments,
        remainingCents,
        locked: this.repo.paidInvoicesOfPurchase(p.id) > 0
      }
    })
  }

  createPurchase(input: PurchaseInput): number {
    const { record, card, firstCents } = this.validatePurchase(input)
    if (card.archived) throw new DomainError(`O cartão "${card.name}" está arquivado. Reative-o para registrar compras.`)
    return transaction(this.db, () => {
      const id = this.repo.insertPurchase(record)
      this.writeInstallments(id, record, card, firstCents)
      return id
    })
  }

  updatePurchase(id: number, input: PurchaseInput): void {
    const current = this.requirePurchase(id)
    const { record, card, firstCents } = this.validatePurchase(input)
    const locked = this.repo.paidInvoicesOfPurchase(id) > 0
    const scheduleChanged =
      record.cardId !== current.card_id ||
      record.totalCents !== current.total_cents ||
      record.purchaseDate !== current.purchase_date ||
      record.installmentCount !== current.installment_count ||
      record.firstInvoiceMonth !== current.first_invoice_month ||
      record.paidInstallmentsBefore !== current.paid_installments_before
    if (locked && scheduleChanged) {
      throw new DomainError(
        'Esta compra já tem parcela em fatura com pagamento. Só é possível alterar descrição, categoria e observações.'
      )
    }
    if (scheduleChanged && record.cardId !== current.card_id && card.archived) {
      throw new DomainError(`O cartão "${card.name}" está arquivado.`)
    }
    transaction(this.db, () => {
      this.repo.updatePurchase(id, record)
      if (scheduleChanged) {
        // Mudou só a data ou o cartão: a 1ª parcela diferente, vinda do banco, continua igual.
        const sameSplit = record.totalCents === current.total_cents && record.installmentCount === current.installment_count && record.paidInstallmentsBefore === 0
        const first = firstCents ?? (sameSplit ? this.firstOfUnequal(id) : null)
        this.repo.deleteInstallments(id)
        this.writeInstallments(id, record, card, first)
        this.repo.deleteEmptyInvoices(current.card_id)
      }
    })
  }

  /** Valor da 1ª parcela, se todas as outras forem iguais entre si. */
  private firstOfUnequal(id: number): number | null {
    const [first, ...later] = this.repo.purchaseInstallments(id)
    if (first?.number !== 1 || later.length === 0 || later.some((x) => x.amount_cents !== later[0]!.amount_cents)) return null
    return first.amount_cents
  }

  /**
   * Valor que a 2ª parcela em diante tem hoje, se ele ainda puder ser corrigido:
   * compra acompanhada desde a 1ª, parcelas iguais e nenhuma dessas faturas paga.
   */
  adjustableInstallment(id: number): number | null {
    const p = this.requirePurchase(id)
    const parts = this.repo.purchaseInstallments(id)
    const later = parts.filter((x) => x.number > 1)
    if (p.paid_installments_before > 0 || later.length === 0) return null
    if (later.some((x) => x.amount_cents !== later[0]!.amount_cents)) return null
    if (later.some((x) => this.requireInvoice(x.invoice_id).paid_cents > 0)) return null
    return later[0]!.amount_cents
  }

  /** Corrige os centavos da 2ª parcela em diante com o que o banco cobrou. Devolve o valor anterior. */
  adjustInstallments(id: number, amountCents: number): number {
    const before = this.adjustableInstallment(id)
    if (before == null) throw new DomainError('As parcelas desta compra não podem mais ser corrigidas: há fatura paga ou valores diferentes.')
    if (!Number.isInteger(amountCents) || amountCents <= 0) throw new DomainError('Valor de parcela inválido.')
    transaction(this.db, () => this.repo.setLaterInstallments(id, amountCents))
    return before
  }

  deletePurchase(id: number): void {
    const current = this.requirePurchase(id)
    if (this.repo.paidInvoicesOfPurchase(id) > 0) {
      throw new DomainError(
        'Esta compra tem parcela em fatura que já recebeu pagamento. Exclua o pagamento da fatura antes de excluir a compra.'
      )
    }
    transaction(this.db, () => {
      this.repo.deletePurchase(id)
      this.repo.deleteEmptyInvoices(current.card_id)
    })
  }

  /* ------------------------------------------------------------ Faturas */

  listInvoices(cardId: number): InvoiceView[] {
    this.requireCard(cardId)
    return this.repo.listInvoices(cardId).map((i) => this.invoiceView(i))
  }

  invoiceDetail(invoiceId: number): InvoiceDetail {
    const inv = this.requireInvoice(invoiceId)
    return {
      invoice: this.invoiceView(inv),
      items: this.repo.invoiceItems(invoiceId),
      credits: this.repo.invoiceCredits(invoiceId),
      payments: this.repo.invoicePayments(invoiceId)
    }
  }

  /** Estorno ou desconto na fatura. Abate o total dela e a despesa da categoria. */
  createCredit(input: InvoiceCreditInput): number {
    const data = invoiceCreditSchema.parse(input)
    const card = this.requireCard(data.cardId)
    if (card.archived) throw new DomainError(`O cartão "${card.name}" está arquivado. Reative-o para registrar estornos.`)
    const category = this.categories.find(data.categoryId)
    if (!category) throw new DomainError('Categoria não encontrada.')
    if (category.kind !== 'despesa') throw new DomainError('Escolha a categoria de despesa da compra que foi estornada.')
    const automatic = invoiceMonthForPurchase(data.date, card.closing_day, card.due_day)
    const month = data.invoiceMonth ?? automatic
    const earliest = monthKeyOf(data.date)
    const latest = addMonths(automatic, 12)
    if (month < earliest || month > latest) {
      throw new DomainError(
        `O estorno deve cair entre ${formatMonthLabel(earliest)} e ${formatMonthLabel(latest)} (estorno em ${formatDateBR(data.date)}).`
      )
    }
    return transaction(this.db, () =>
      this.repo.insertCredit({
        invoiceId: this.ensureInvoice(card, month),
        categoryId: category.id,
        description: data.description,
        amountCents: data.amountCents,
        date: data.date,
        notes: data.notes
      })
    )
  }

  deleteCredit(id: number): void {
    const credit = this.repo.findCredit(id)
    if (!credit) throw new DomainError('Estorno não encontrado.')
    const invoice = this.requireInvoice(credit.invoice_id)
    transaction(this.db, () => {
      this.repo.deleteCredit(id)
      this.repo.deleteEmptyInvoices(invoice.card_id)
    })
  }

  /** fromBank: pagamento que veio do extrato (ou da planilha exportada) e pode ter o centavo arredondado pelo banco. */
  payInvoice(input: InvoicePaymentInput, fromBank = false): number {
    const data = invoicePaymentSchema.parse(input)
    const inv = this.requireInvoice(data.invoiceId)
    const remaining = inv.total_cents - inv.paid_cents
    if (remaining <= 0) throw new DomainError('Esta fatura já está paga.')
    if (data.amountCents > remaining + (fromBank ? BANK_ROUNDING_CENTS : 0)) {
      throw new DomainError(`O valor informado é maior que o restante da fatura (${formatBRL(remaining)}).`)
    }
    const account = requireAccount(this.accounts, data.accountId)
    if (account.nature === 'beneficio') {
      throw new DomainError('Fatura de cartão não pode ser paga com saldo de VA/VR.')
    }
    requireActive(account)
    requireDateOnOrAfterStart(account, data.date)
    return transaction(this.db, () => {
      const id = this.repo.insertPayment(inv.id, account.id, data.amountCents, data.date)
      assertBalanceRules(this.accounts, [account.id])
      return id
    })
  }

  deletePayment(paymentId: number): void {
    const p = this.repo.findPayment(paymentId)
    if (!p) throw new DomainError('Pagamento não encontrado.')
    transaction(this.db, () => {
      this.repo.deletePayment(paymentId)
      assertBalanceRules(this.accounts, [p.account_id])
    })
  }

  /** Soma do que ainda falta pagar em todos os cartões (para o resumo de dívidas). */
  totalOpenCents(): number {
    return this.repo.listCards().reduce((sum, c) => sum + this.committed(c.id), 0)
  }

  /* ------------------------------------------------------------ Internos */

  private toView(c: CardRow): CardView {
    const today = this.today()
    const invoices = this.repo.listInvoices(c.id)
    const currentInvoiceMonth = invoiceMonthForPurchase(today, c.closing_day, c.due_day)
    let committed = 0
    let closedUnpaid = 0
    let currentInvoiceCents = 0
    for (const inv of invoices) {
      const remaining = Math.max(0, inv.total_cents - inv.paid_cents)
      committed += remaining
      if (inv.closing_date <= today) closedUnpaid += remaining
      if (inv.reference_month === currentInvoiceMonth) currentInvoiceCents = inv.total_cents
    }
    return {
      id: c.id,
      name: c.name,
      institution: c.institution,
      limitCents: c.limit_cents,
      closingDay: c.closing_day,
      dueDay: c.due_day,
      color: c.color,
      notes: c.notes,
      archived: c.archived === 1,
      committedCents: committed,
      availableCents: c.limit_cents - committed,
      currentInvoiceMonth,
      currentInvoiceCents,
      closedUnpaidCents: closedUnpaid,
      purchaseCount: this.repo.purchaseCount(c.id)
    }
  }

  private committed(cardId: number): number {
    return this.repo.listInvoices(cardId).reduce((s, i) => s + Math.max(0, i.total_cents - i.paid_cents), 0)
  }

  private invoiceView(i: InvoiceRow): InvoiceView {
    const today = this.today()
    const remaining = Math.max(0, i.total_cents - i.paid_cents)
    const closed = today >= i.closing_date
    const status = !closed ? 'aberta' : remaining === 0 ? 'paga' : 'fechada'
    return {
      id: i.id,
      cardId: i.card_id,
      referenceMonth: i.reference_month,
      closingDate: i.closing_date,
      dueDate: i.due_date,
      totalCents: i.total_cents,
      purchasesCents: i.purchases_cents,
      creditsCents: i.credits_cents,
      carriedCents: i.carried_cents,
      paidCents: i.paid_cents,
      remainingCents: remaining,
      status,
      overdue: status === 'fechada' && today > i.due_date,
      installmentCount: i.installment_count
    }
  }

  private writeInstallments(purchaseId: number, record: PurchaseRecord, card: CardRow, firstCents: number | null): void {
    for (const part of installmentPlan(record.totalCents, record.installmentCount, record.firstInvoiceMonth, record.paidInstallmentsBefore, firstCents)) {
      const invoiceId = this.ensureInvoice(card, part.invoiceMonth)
      this.repo.insertInstallment(purchaseId, invoiceId, part.number, part.amountCents)
    }
  }

  private ensureInvoice(card: CardRow, month: string): number {
    const existing = this.repo.findInvoiceByMonth(card.id, month)
    if (existing) return existing.id
    const d = invoiceDates(month, card.closing_day, card.due_day)
    return this.repo.insertInvoice(card.id, month, d.closingDate, d.dueDate)
  }

  private validatePurchase(input: PurchaseInput): { record: PurchaseRecord; card: CardRow; firstCents: number | null } {
    const data = purchaseInputSchema.parse(input)
    const card = this.requireCard(data.cardId)
    const category = this.categories.find(data.categoryId)
    if (!category) throw new DomainError('Categoria não encontrada.')
    if (category.kind !== 'despesa') throw new DomainError('Escolha uma categoria de despesa para a compra.')
    if (data.installmentCount > data.totalCents) {
      throw new DomainError('O valor é pequeno demais para essa quantidade de parcelas.')
    }

    const paidBefore = data.paidInstallmentsBefore
    const purchaseMonth = monthKeyOf(data.purchaseDate)
    const byPurchase = invoiceMonthForPurchase(data.purchaseDate, card.closing_day, card.due_day)
    // Com parcelas já pagas, a próxima vai, por padrão, para a próxima fatura em aberto a partir de hoje.
    const byToday = invoiceMonthForPurchase(this.today(), card.closing_day, card.due_day)
    const automatic = paidBefore > 0 && byToday > byPurchase ? byToday : byPurchase
    const firstInvoiceMonth = data.firstInvoiceMonth ?? automatic
    const latest = addMonths(automatic, 12)
    if (firstInvoiceMonth < purchaseMonth || firstInvoiceMonth > latest) {
      const which = paidBefore > 0 ? `A parcela ${paidBefore + 1}` : 'A primeira parcela'
      throw new DomainError(
        `${which} deve cair entre ${formatMonthLabel(purchaseMonth)} e ${formatMonthLabel(latest)} (compra em ${formatDateBR(data.purchaseDate)}).`
      )
    }
    return {
      card,
      firstCents: data.firstInstallmentCents,
      record: {
        cardId: card.id,
        description: data.description,
        totalCents: data.totalCents,
        categoryId: category.id,
        purchaseDate: data.purchaseDate,
        installmentCount: data.installmentCount,
        firstInvoiceMonth,
        paidInstallmentsBefore: paidBefore,
        notes: data.notes
      }
    }
  }

  private assertUniqueName(name: string, selfId: number | null): void {
    const clash = this.repo
      .listCards()
      .find((c) => c.id !== selfId && c.name.trim().toLocaleLowerCase('pt-BR') === name.trim().toLocaleLowerCase('pt-BR'))
    if (clash) throw new DomainError(`Já existe um cartão chamado "${clash.name}".`)
  }

  private requireCard(id: number): CardRow {
    const c = this.repo.findCard(id)
    if (!c) throw new DomainError('Cartão não encontrado.')
    return c
  }

  private requirePurchase(id: number) {
    const p = this.repo.findPurchase(id)
    if (!p) throw new DomainError('Compra não encontrada.')
    return p
  }

  private requireInvoice(id: number): InvoiceRow {
    const i = this.repo.findInvoice(id)
    if (!i) throw new DomainError('Fatura não encontrada.')
    return i
  }
}
