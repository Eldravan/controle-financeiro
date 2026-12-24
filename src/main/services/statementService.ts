import { randomUUID } from 'node:crypto'
import { ZodError } from 'zod'
import { BANK_ROUNDING_CENTS, invoiceDates } from '@shared/cards'
import { addDays, addMonths, formatDateBR, formatMonthLabel, monthKeyOf } from '@shared/date'
import { DomainError } from '@shared/errors'
import { formatBRL } from '@shared/money'
import type { CardView, InvoiceView } from '@shared/schemas/cards'
import type { AccountView } from '@shared/schemas/finance'
import {
  statementImportSchema,
  statementTargetSchema,
  type CategorySuggestion,
  type ImportBatchView,
  type RowStatus,
  type RowType,
  type StatementAnalysis,
  type StatementImportInput,
  type StatementImportResult,
  type StatementRow,
  type StatementRowChoice,
  type StatementTarget
} from '@shared/schemas/statement'
import { transaction, type Db } from '../db/connection'
import { AccountsRepo } from '../repositories/accountsRepo'
import { TransactionsRepo } from '../repositories/transactionsRepo'
import { norm } from '../spreadsheet/cells'
import { merchantKey } from '../statements/merchants'
import type { ParsedStatement, StatementLine } from '../statements/types'
import type { AccountService } from './accountService'
import type { CardService } from './cardService'
import type { CategoryRuleService } from './categoryRuleService'
import { assertBalanceRules, withDeferredBalanceChecks } from './guards'
import type { InvestmentService } from './investmentService'
import type { TransactionService } from './transactionService'
import type { TransferService } from './transferService'

export interface StatementDeps {
  accounts: AccountService
  cards: CardService
  transactions: TransactionService
  transfers: TransferService
  investments: InvestmentService
  rules: CategoryRuleService
}

type RecordType = 'transacao' | 'pendente_pago' | 'transferencia' | 'pagamento_fatura' | 'investimento' | 'compra' | 'credito' | 'parcela'

/** Validade da análise. Folgada: escolher a categoria de muitas linhas leva tempo. */
const ANALYSIS_TTL_MS = 3 * 60 * 60 * 1000
/** Dias de diferença aceitos entre o banco e o que foi digitado à mão. */
const MANUAL_DAYS = 3
/** Um lançamento pendente costuma ser pago alguns dias antes ou depois do vencimento. */
const PENDING_DAYS = 10
/** Entre o pagamento e o vencimento da fatura. */
const INVOICE_DAYS = 40
/** Entre o fechamento do arquivo e o do cartão cadastrado, para achar o mês da fatura. */
const CLOSING_DAYS = 10
/**
 * Diferença aceita no valor da parcela, por causa da divisão do total: há banco que
 * põe toda a sobra na 1ª parcela, e ela é sempre menor que o número de parcelas.
 */
const installmentTolerance = (count: number): number => Math.max(2, count)

const TABLES: Record<RecordType, string> = {
  transacao: 'transactions',
  pendente_pago: 'transactions',
  transferencia: 'transfers',
  pagamento_fatura: 'invoice_payments',
  investimento: 'investment_transactions',
  compra: 'credit_card_purchases',
  credito: 'invoice_credits',
  parcela: 'credit_card_purchases'
}

interface Pending {
  token: string
  statement: ParsedStatement
  analysis: StatementAnalysis
  /** Total de alterações no banco logo após a análise: se mudar, a análise ficou velha. */
  fingerprint: number
  expiresAt: number
}

/** Linha que uma importação anterior já criou, nesta mesma conta ou cartão. */
interface Mark {
  externalId: string | null
  date: string
  amountCents: number
  rawText: string
  invoiceMonth: string | null
  recordKey: string
  /** O lançamento criado ainda existe (o usuário pode ter excluído depois). */
  exists: boolean
}

/** Lançamento que já está no app e pode ser o mesmo da linha. */
interface Existing {
  key: string
  date: string
  amountCents: number
  label: string
}

interface ExistingPurchase {
  id: number
  description: string
  count: number
  totalCents: number
  /** Mês em que cairia a parcela 1, mesmo que ela tenha sido paga antes do app. */
  startMonth: string
}

const daysBetween = (a: string, b: string): number =>
  Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000

const titleOf = (line: StatementLine): string => (line.title ?? line.description).trim()

/** "TV - Parcela 5/10" → "TV": o número da parcela já fica guardado na compra. */
const purchaseName = (line: StatementLine): string => {
  const text = titleOf(line)
  if (!line.installment) return text
  return (
    text
      .replace(/\s*[-–(]?\s*(?:parcela|parc\.?)?\s*\d{1,2}\s*(?:\/|de)\s*\d{1,2}\)?\s*$/i, '')
      .trim() || text
  )
}

const shortText = (text: string): string => text.trim().slice(0, 120).trim() || 'Sem descrição'

/** Agrupa por chave e entrega cada item uma única vez. */
class Pool<T> {
  private readonly items = new Map<string, T[]>()
  constructor(list: T[], key: (item: T) => string | null) {
    for (const item of list) {
      const k = key(item)
      if (k == null) continue
      const bucket = this.items.get(k)
      if (bucket) bucket.push(item)
      else this.items.set(k, [item])
    }
  }
  find(key: string, ok: (item: T) => boolean = () => true): T | undefined {
    return this.items.get(key)?.find(ok)
  }
}

/**
 * Importação de extrato (conta) e fatura (cartão), em duas etapas:
 *  1. analyze: compara com o que já está no app e sugere tipo e categoria. Não grava nada.
 *  2. import: grava, numa única transação, só o que o usuário confirmou.
 *
 * Grava pelos mesmos services do app, então valem as mesmas regras. Datas e
 * valores vêm sempre da análise guardada aqui, nunca da interface.
 */
export class StatementService {
  /** Só a última análise vale; ela fica apenas na memória do processo principal. */
  private pending: Pending | null = null
  private readonly accountsRepo: AccountsRepo
  private readonly transactionsRepo: TransactionsRepo

  constructor(
    private readonly db: Db,
    private readonly today: () => string,
    private readonly svc: StatementDeps
  ) {
    this.accountsRepo = new AccountsRepo(db)
    this.transactionsRepo = new TransactionsRepo(db)
  }

  /* ------------------------------------------------------------ Análise */

  analyze(statement: ParsedStatement, fileName: string, input: StatementTarget): StatementAnalysis {
    this.pending = null
    const target = statementTargetSchema.parse(input)
    if (statement.currency !== 'BRL') {
      throw new DomainError(`O arquivo está em outra moeda (${statement.currency}). Por enquanto o app só trabalha com real.`)
    }
    if (statement.lines.length === 0) throw new DomainError('O arquivo não tem nenhuma movimentação.')

    const dates = statement.lines.map((l) => l.date).sort()
    const base = {
      token: randomUUID(),
      fileName,
      label: statement.label,
      target: statement.target,
      periodStart: statement.periodStart ?? dates[0]!,
      periodEnd: statement.periodEnd ?? dates[dates.length - 1]!,
      check: statement.check
    }
    const analysis =
      statement.target === 'conta'
        ? { ...base, ...this.analyzeAccount(statement, target.accountId) }
        : { ...base, ...this.analyzeCard(statement, target.cardId, target.invoiceMonth) }
    this.pending = {
      token: base.token,
      statement,
      analysis,
      fingerprint: this.fingerprint(),
      expiresAt: Date.now() + ANALYSIS_TTL_MS
    }
    return analysis
  }

  /** Descarta a análise pendente (ex.: o usuário cancelou a prévia). */
  cancel(): void {
    this.pending = null
  }

  private analyzeAccount(statement: ParsedStatement, accountId: number | null) {
    if (accountId == null) throw new DomainError('Escolha a conta deste extrato.')
    const account = this.svc.accounts.get(accountId)
    if (account.archived) throw new DomainError(`A conta "${account.name}" está arquivada. Reative-a para importar.`)
    if (account.nature === 'beneficio') throw new DomainError('O extrato do banco não pode ir para uma conta de VA/VR.')

    const suggest = this.svc.rules.suggester()
    const marks = this.matchMarks(statement.lines, this.marks('account_id', account.id), null)
    const existing = this.accountMovements(account.id)
    const pendings = this.pendings(account.id)
    const invoices = this.openInvoices()
    const canPayInvoice = invoices.length > 0
    const used = new Set<string>()

    // O que já foi importado antes não pode casar também com outra linha do arquivo.
    for (const m of marks.byLine.values()) used.add(m.mark.recordKey)

    const analyzeLine = (line: StatementLine): StatementRow => {
      const row = this.baseRow(line)
      if (line.hint === 'saldo' || line.amountCents === 0) {
        return { ...row, status: 'ignorado', message: 'Linha só informativa: não é uma movimentação.' }
      }
      const out = line.amountCents < 0
      const main: RowType = out ? 'despesa' : 'receita'
      row.types = out ? ['despesa', 'transferencia', 'investimento'] : ['receita', 'transferencia', 'investimento']
      // O banco pode dar outro nome ao pagamento da fatura: o usuário também pode dizer que é um.
      if (out && canPayInvoice) row.types.push('pagamento_fatura')
      row.type = main
      row.suggestion = this.suggestFor(suggest, line, main)
      if (line.hint === 'transferencia_propria') row.type = 'transferencia'
      if (line.hint === 'aplicacao' || line.hint === 'resgate') row.type = 'investimento'
      if (line.hint === 'pagamento_fatura' && out) {
        // Nunca vira despesa. Transferência fica disponível: pode ser dinheiro para a conta do mesmo banco.
        row.types = ['pagamento_fatura', 'transferencia']
        row.type = 'pagamento_fatura'
        row.suggestion = null
      }

      if (line.date < account.initialBalanceDate) {
        return {
          ...row,
          status: 'bloqueado',
          message: `É anterior ao saldo inicial da conta (${formatDateBR(account.initialBalanceDate)}), então já está dentro dele.`
        }
      }
      const known = this.markStatus(marks.byLine.get(line.id))
      if (known) return { ...row, ...known }

      const same = this.takeNearest(existing, line, used, marks.records)
      if (same) return { ...row, ...this.manualDuplicate(same) }

      if (line.hint === 'pagamento_fatura' && out) {
        const invoice = this.takeInvoice(invoices, line)
        if (!invoice) {
          return {
            ...row,
            status: 'bloqueado',
            message:
              'Pagamento de fatura do cartão, mas não há no app uma fatura em aberto com esse valor. Importe a fatura primeiro e depois este extrato de novo: o pagamento não é uma despesa nova.'
          }
        }
        return { ...row, invoiceId: invoice.id }
      }

      const pending = pendings.find(
        (p) => !used.has(p.key) && p.amountCents === line.amountCents && daysBetween(p.date, line.date) <= PENDING_DAYS
      )
      if (pending && (row.type === 'despesa' || row.type === 'receita')) {
        used.add(pending.key)
        return {
          ...row,
          types: ['pagar_pendente', ...row.types],
          type: 'pagar_pendente',
          pendingId: Number(pending.key.split(':')[1]),
          message: `Parece o lançamento pendente "${pending.label}". Ele será marcado como ${out ? 'pago' : 'recebido'}.`
        }
      }
      return row
    }
    // Em ordem de data, porque um pagamento muda o que falta na fatura; devolve na ordem do arquivo.
    const byId = new Map(
      [...statement.lines].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).map((line) => [line.id, analyzeLine(line)])
    )
    const rows = statement.lines.map((line) => byId.get(line.id)!)

    const closing = statement.closingBalance
    return {
      accountId: account.id,
      cardId: null,
      invoiceMonth: null,
      invoiceMonthGuessed: false,
      invoiceOpen: false,
      rows,
      linesCents: this.sumLines(rows),
      closingBalance:
        closing && closing.date >= account.initialBalanceDate
          ? { date: closing.date, bankCents: closing.cents, appCents: this.balanceAt(account, closing.date) }
          : null,
      missing: []
    }
  }

  private analyzeCard(statement: ParsedStatement, cardId: number | null, chosenMonth: string | null) {
    if (cardId == null) throw new DomainError('Escolha o cartão desta fatura.')
    const card = this.svc.cards.get(cardId)
    if (card.archived) throw new DomainError(`O cartão "${card.name}" está arquivado. Reative-o para importar.`)
    const informed = chosenMonth ?? statement.invoiceMonth
    const month = informed ?? this.monthByClosing(card, statement.closingDate)
    if (month == null) throw new DomainError('O arquivo não diz o mês da fatura. Informe o mês do vencimento.')

    const suggest = this.svc.rules.suggester()
    const allMarks = this.marks('card_id', card.id)
    const marks = this.matchMarks(statement.lines, allMarks, month)
    const existing = this.cardRecords(card.id)
    const purchases = this.installmentPurchases(card.id)
    const used = new Set<string>()
    for (const m of marks.byLine.values()) used.add(m.mark.recordKey)

    const rows = statement.lines.map((line): StatementRow => {
      const row = this.baseRow(line)
      if (line.hint === 'saldo' || line.hint === 'pagamento_recebido' || line.amountCents === 0) {
        return { ...row, status: 'ignorado', message: 'Pagamento ou saldo da fatura anterior: não é uma compra.' }
      }
      const refund = line.amountCents > 0
      row.type = refund ? 'estorno' : 'compra'
      row.types = [row.type]
      row.suggestion = this.suggestFor(suggest, line, 'despesa')

      if (monthKeyOf(line.date) > month) {
        return {
          ...row,
          status: 'bloqueado',
          message: `A data é posterior ao vencimento da fatura de ${formatMonthLabel(month)}. Confira o mês escolhido.`
        }
      }
      const known = this.markStatus(marks.byLine.get(line.id))
      if (known) return { ...row, ...known }

      if (line.installment && !refund) {
        const match = this.takePurchase(purchases, allMarks, line, month, used)
        if (match) return { ...row, ...match }
        return row
      }
      const same = this.takeNearest(existing, line, used, marks.records)
      if (same) return { ...row, ...this.manualDuplicate(same) }
      return row
    })

    return {
      accountId: null,
      cardId: card.id,
      invoiceMonth: month,
      invoiceMonthGuessed: informed == null,
      invoiceOpen: (statement.closingDate ?? invoiceDates(month, card.closingDay, card.dueDay).closingDate) > this.today(),
      rows,
      linesCents: -this.sumLines(rows),
      closingBalance: null,
      missing: this.missingLines(allMarks, marks.used, statement.lines, marks.byLine, month)
    }
  }

  private baseRow(line: StatementLine): StatementRow {
    return {
      id: line.id,
      date: line.date,
      description: purchaseName(line),
      bankText: line.description,
      amountCents: line.amountCents,
      installment: line.installment,
      status: 'novo',
      message: null,
      types: [],
      type: null,
      suggestion: null,
      pendingId: null,
      invoiceId: null,
      purchaseId: null,
      merchantKey: merchantKey(titleOf(line))
    }
  }

  /** Primeiro pelo nome da loja; depois pelo texto todo do banco ("SALÁRIO EMPRESA X"). */
  private suggestFor(
    suggest: ReturnType<CategoryRuleService['suggester']>,
    line: StatementLine,
    kind: 'receita' | 'despesa'
  ): CategorySuggestion | null {
    const found = suggest(titleOf(line), kind) ?? suggest(line.description, kind)
    // "IOF de Netflix" é imposto, não assinatura; mas vale o que o usuário já escolheu.
    return line.hint === 'encargo' && kind === 'despesa' && (!found || found.source === 'lista') ? suggest('IOF', 'despesa') : found
  }

  /** Mês da fatura do cartão cujo fechamento é o mais próximo do que está no arquivo. */
  private monthByClosing(card: CardView, closingDate: string | null): string | null {
    if (closingDate == null) return null
    const best = [-1, 0, 1, 2]
      .map((d) => addMonths(monthKeyOf(closingDate), d))
      .map((month) => ({ month, days: daysBetween(invoiceDates(month, card.closingDay, card.dueDay).closingDate, closingDate) }))
      .sort((a, b) => a.days - b.days)[0]!
    return best.days <= CLOSING_DAYS ? best.month : null
  }

  private sumLines(rows: StatementRow[]): number {
    return rows.reduce((sum, r) => (r.status === 'ignorado' ? sum : sum + r.amountCents), 0)
  }

  /* ------------------------------------------------------------ Repetidos */

  private marks(column: 'account_id' | 'card_id', id: number): Mark[] {
    const rows = this.db
      .prepare(
        `SELECT it.external_id, it.date, it.amount_cents, it.raw_text, it.record_type, it.record_id, b.invoice_month
           FROM import_items it JOIN import_batches b ON b.id = it.batch_id
          WHERE b.${column} = ? ORDER BY it.id`
      )
      .all(id) as Array<{
      external_id: string | null
      date: string
      amount_cents: number
      raw_text: string
      record_type: RecordType
      record_id: number
      invoice_month: string | null
    }>
    return rows.map((r) => ({
      externalId: r.external_id,
      date: r.date,
      amountCents: r.amount_cents,
      rawText: r.raw_text,
      invoiceMonth: r.invoice_month,
      recordKey: `${TABLES[r.record_type]}:${r.record_id}`,
      exists: this.recordExists(r.record_type, r.record_id)
    }))
  }

  private recordExists(type: RecordType, id: number): boolean {
    return this.db.prepare(`SELECT 1 FROM ${TABLES[type]} WHERE id = ?`).get(id) !== undefined
  }

  /**
   * Liga cada linha do arquivo a no máximo uma linha já importada. Primeiro pelo
   * identificador do banco; depois por data, valor e texto. Linhas iguais no mesmo
   * dia são contadas: se antes entraram 2 e agora vieram 3, uma é nova.
   */
  private matchMarks(lines: StatementLine[], marks: Mark[], month: string | null) {
    const used = new Set<Mark>()
    const byLine = new Map<string, { mark: Mark; sure: boolean }>()
    const key = (date: string, amount: number, text: string): string => `${date}|${amount}|${text}`
    const byId = new Pool(marks, (m) => (m.externalId ? key(m.date, m.amountCents, m.externalId) : null))
    const byText = new Pool(marks, (m) => key(m.date, m.amountCents, norm(m.rawText)))
    // Uma parcela se repete todo mês: só vale a marca da mesma fatura.
    const fits = (line: StatementLine) => (m: Mark): boolean => !used.has(m) && (!line.installment || m.invoiceMonth === month)

    for (const line of lines) {
      if (!line.externalId) continue
      const mark = byId.find(key(line.date, line.amountCents, line.externalId), fits(line))
      if (!mark) continue
      used.add(mark)
      byLine.set(line.id, { mark, sure: true })
    }
    for (const line of lines) {
      if (byLine.has(line.id)) continue
      const mark = byText.find(key(line.date, line.amountCents, norm(line.description)), fits(line))
      if (!mark) continue
      used.add(mark)
      // Identificadores diferentes: pode ser outra compra igual no mesmo dia.
      byLine.set(line.id, { mark, sure: !(line.externalId && mark.externalId) })
    }
    return { byLine, used, records: new Set(marks.map((m) => m.recordKey)) }
  }

  private markStatus(match: { mark: Mark; sure: boolean } | undefined): { status: RowStatus; message: string } | null {
    if (!match) return null
    if (!match.mark.exists) {
      return { status: 'possivel_repetido', message: 'Você já importou esta linha e depois excluiu o lançamento.' }
    }
    return match.sure
      ? { status: 'ja_importado', message: 'Já foi importada antes.' }
      : { status: 'possivel_repetido', message: 'Uma linha igual, do mesmo dia, já foi importada.' }
  }

  private manualDuplicate(e: Existing): { status: RowStatus; message: string } {
    return {
      status: 'possivel_repetido',
      message: `Parece que já está no app: "${e.label}", ${formatBRL(Math.abs(e.amountCents))} em ${formatDateBR(e.date)}.`
    }
  }

  /**
   * Procura o mesmo valor em data próxima. O que veio de outra importação só conta
   * no mesmo dia: um café de R$ 5,00 por dia não é repetido.
   */
  private takeNearest(pool: Pool<Existing>, line: StatementLine, used: Set<string>, imported: Set<string>): Existing | null {
    for (let distance = 0; distance <= MANUAL_DAYS; distance++) {
      for (const date of distance === 0 ? [line.date] : [addDays(line.date, -distance), addDays(line.date, distance)]) {
        const found = pool.find(`${date}|${line.amountCents}`, (e) => !used.has(e.key) && (distance === 0 || !imported.has(e.key)))
        if (found) {
          used.add(found.key)
          return found
        }
      }
    }
    return null
  }

  private accountMovements(accountId: number): Pool<Existing> {
    const rows = this.db
      .prepare(
        `SELECT m.date, m.source, m.source_id, m.delta, t.description
           FROM account_movements m
           LEFT JOIN transactions t ON m.source = 'transacao' AND t.id = m.source_id
          WHERE m.account_id = ? AND (t.kind IS NULL OR t.kind <> 'ajuste')`
      )
      .all(accountId) as Array<{ date: string; source: string; source_id: number; delta: number; description: string | null }>
    const LABELS: Record<string, [table: string, label: string]> = {
      transacao: ['transactions', 'Lançamento'],
      transferencia_saida: ['transfers', 'Transferência'],
      transferencia_entrada: ['transfers', 'Transferência'],
      pagamento_fatura: ['invoice_payments', 'Pagamento de fatura'],
      pagamento_divida: ['debt_payments', 'Pagamento de dívida'],
      aplicacao: ['investment_transactions', 'Aplicação'],
      resgate: ['investment_transactions', 'Resgate']
    }
    return new Pool(
      rows.map((r) => ({
        key: `${LABELS[r.source]![0]}:${r.source_id}`,
        date: r.date,
        amountCents: r.delta,
        label: r.description ?? LABELS[r.source]![1]
      })),
      (e) => `${e.date}|${e.amountCents}`
    )
  }

  private cardRecords(cardId: number): Pool<Existing> {
    const rows = this.db
      .prepare(
        `SELECT 'credit_card_purchases:' || id AS key, purchase_date AS date, -total_cents AS amountCents, description AS label
           FROM credit_card_purchases WHERE card_id = ? AND installment_count = 1
         UNION ALL
         SELECT 'invoice_credits:' || k.id, k.date, k.amount_cents, k.description
           FROM invoice_credits k JOIN invoices i ON i.id = k.invoice_id WHERE i.card_id = ?`
      )
      .all(cardId, cardId) as unknown as Existing[]
    return new Pool(rows, (e) => `${e.date}|${e.amountCents}`)
  }

  /** Lançamentos pendentes que podem ser pagos por esta conta. */
  private pendings(accountId: number): Existing[] {
    return this.db
      .prepare(
        `SELECT 'transactions:' || id AS key, COALESCE(due_date, date) AS date, description AS label,
                CASE kind WHEN 'despesa' THEN -amount_cents ELSE amount_cents END AS amountCents
           FROM transactions
          WHERE status = 'pendente' AND kind IN ('receita', 'despesa') AND (account_id IS NULL OR account_id = ?)
          ORDER BY COALESCE(due_date, date), id`
      )
      .all(accountId) as unknown as Existing[]
  }

  /* ------------------------------------------------------------ Parcelas */

  private installmentPurchases(cardId: number): ExistingPurchase[] {
    const rows = this.db
      .prepare(
        `SELECT id, description, installment_count, total_cents, first_invoice_month, paid_installments_before
           FROM credit_card_purchases WHERE card_id = ? AND installment_count > 1 ORDER BY id`
      )
      .all(cardId) as Array<{
      id: number
      description: string
      installment_count: number
      total_cents: number
      first_invoice_month: string
      paid_installments_before: number
    }>
    return rows.map((r) => ({
      id: r.id,
      description: r.description,
      count: r.installment_count,
      totalCents: r.total_cents,
      startMonth: addMonths(r.first_invoice_month, -r.paid_installments_before)
    }))
  }

  /**
   * "TV 6/10" é a mesma compra que "TV 5/10" do mês anterior: mesma quantidade de
   * parcelas, mesmo valor e a parcela 1 no mesmo mês. Vale nos dois sentidos, para
   * a fatura antiga importada depois da nova.
   */
  private takePurchase(
    purchases: ExistingPurchase[],
    marks: Mark[],
    line: StatementLine,
    month: string,
    used: Set<string>
  ): Partial<StatementRow> | null {
    const { number, count } = line.installment!
    const startMonth = addMonths(month, 1 - number)
    const name = merchantKey(purchaseName(line))
    const free = purchases.filter((p) => !used.has(`credit_card_purchases:${p.id}`) && p.count === count)
    // Há banco que repete o mesmo identificador em todas as parcelas da compra.
    const sameId = new Set(line.externalId ? marks.filter((m) => m.externalId === line.externalId).map((m) => m.recordKey) : [])
    const byBankId = free.find((p) => sameId.has(`credit_card_purchases:${p.id}`))
    const same = free.filter(
      (p) =>
        p.startMonth === startMonth &&
        Math.abs(p.totalCents / p.count + line.amountCents) <= installmentTolerance(count)
    )
    const exact = byBankId ?? same.find((p) => merchantKey(p.description) === name)
    const found = exact ?? same[0]
    if (!found) return null
    used.add(`credit_card_purchases:${found.id}`)
    const current = exact && number > 1 ? this.svc.cards.adjustableInstallment(exact.id) : null
    const difference = current == null ? 0 : -line.amountCents - current
    if (exact && difference !== 0 && Math.abs(difference) <= installmentTolerance(count)) {
      return {
        types: ['ajustar_parcela'],
        type: 'ajustar_parcela',
        suggestion: null,
        purchaseId: exact.id,
        message: `Parcela da compra "${exact.description}", que já está no app. O banco cobrou ${formatBRL(-line.amountCents)}, e o app corrige as parcelas que faltam.`
      }
    }
    return exact
      ? { status: 'parcela_existente', message: `Parcela da compra "${found.description}", que já está no app.` }
      : {
          status: 'possivel_repetido',
          message: `Parece a parcela ${number}/${count} da compra "${found.description}", que já está no app.`
        }
  }

  /** O que foi importado antes para esta fatura e não veio (ou mudou) no arquivo novo. */
  private missingLines(
    marks: Mark[],
    used: Set<Mark>,
    lines: StatementLine[],
    byLine: Map<string, unknown>,
    month: string
  ): StatementAnalysis['missing'] {
    // O mesmo arquivo em outro formato pode trazer o texto diferente: data e valor iguais bastam.
    const free = new Map<string, number>()
    for (const l of lines) {
      if (byLine.has(l.id)) continue
      const k = `${l.date}|${l.amountCents}`
      free.set(k, (free.get(k) ?? 0) + 1)
    }
    return marks
      .filter((m) => m.invoiceMonth === month && m.exists && !used.has(m))
      .filter((m) => {
        const k = `${m.date}|${m.amountCents}`
        const n = free.get(k) ?? 0
        if (n > 0) free.set(k, n - 1)
        return n === 0
      })
      .map((m) => ({ date: m.date, description: m.rawText, amountCents: m.amountCents }))
  }

  /* ------------------------------------------------------------ Pagamento de fatura */

  private openInvoices(): Array<{ id: number; dueDate: string; remainingCents: number }> {
    return this.svc.cards
      .list()
      .filter((c: CardView) => !c.archived)
      .flatMap((c: CardView) => this.svc.cards.listInvoices(c.id))
      .filter((i: InvoiceView) => i.remainingCents > 0)
      .map((i: InvoiceView) => ({ id: i.id, dueDate: i.dueDate, remainingCents: i.remainingCents }))
  }

  /** Fatura que este pagamento quita: valor exato; depois, a que vence primeiro; por fim, a vencida mais recente. */
  private takeInvoice(invoices: Array<{ id: number; dueDate: string; remainingCents: number }>, line: StatementLine) {
    const amount = -line.amountCents
    const exact = (i: { remainingCents: number }): number => Number(Math.abs(i.remainingCents - amount) <= BANK_ROUNDING_CENTS)
    const near = invoices
      .filter((i) => i.remainingCents > 0 && i.remainingCents + BANK_ROUNDING_CENTS >= amount && daysBetween(i.dueDate, line.date) <= INVOICE_DAYS)
      .sort(
        (a, b) =>
          exact(b) - exact(a) ||
          Number(a.dueDate < line.date) - Number(b.dueDate < line.date) ||
          daysBetween(a.dueDate, line.date) - daysBetween(b.dueDate, line.date)
      )[0]
    if (near) near.remainingCents -= amount
    return near ?? null
  }

  private balanceAt(account: AccountView, date: string): number {
    const moved = this.db
      .prepare('SELECT COALESCE(SUM(delta), 0) AS total FROM account_movements WHERE account_id = ? AND date BETWEEN ? AND ?')
      .get(account.id, account.initialBalanceDate, date) as { total: number }
    return account.initialBalanceCents + moved.total
  }

  /* ------------------------------------------------------------ Gravação */

  import(input: StatementImportInput): StatementImportResult {
    const data = statementImportSchema.parse(input)
    const pending = this.pending
    if (!pending || pending.token !== data.token) throw new DomainError('Esta análise não vale mais. Escolha o arquivo de novo.')
    this.pending = null
    if (Date.now() > pending.expiresAt) throw new DomainError('A análise expirou. Escolha o arquivo de novo.')
    if (this.fingerprint() !== pending.fingerprint) {
      throw new DomainError('Os dados do app mudaram depois da análise. Escolha o arquivo de novo.')
    }

    const { check, linesCents, target } = pending.analysis
    const checked = check.status === 'confere' || (target === 'cartao' && data.typedTotalCents != null && Math.abs(data.typedTotalCents - linesCents) <= BANK_ROUNDING_CENTS)
    if (!checked && !data.acceptMismatch) {
      // A prévia continua valendo: falta só o usuário confirmar.
      this.pending = pending
      throw new DomainError('A soma do que foi lido não foi conferida com o total do arquivo. Confirme na prévia para importar assim mesmo.')
    }

    const lines = new Map(pending.statement.lines.map((l) => [l.id, l]))
    const rows = new Map(pending.analysis.rows.map((r) => [r.id, r]))
    const seen = new Set<string>()
    const chosen = data.rows.map((choice) => {
      const row = rows.get(choice.id)
      const line = lines.get(choice.id)
      if (!row || !line || seen.has(choice.id)) throw new DomainError('A lista enviada não confere com a análise.')
      seen.add(choice.id)
      if (row.status !== 'novo' && row.status !== 'possivel_repetido') {
        throw new DomainError(`"${row.description}" não pode ser importada: ${row.message ?? 'linha ignorada'}`)
      }
      if (!row.types.includes(choice.type)) throw new DomainError(`Tipo inválido para "${row.description}".`)
      return { choice, row, line }
    })
    // Em ordem de data: um resgate depende da aplicação feita antes dele.
    chosen.sort((a, b) => (a.line.date < b.line.date ? -1 : a.line.date > b.line.date ? 1 : 0))

    try {
      const batchId = transaction(this.db, () => {
        const { analysis, statement } = pending
        const id = Number(
          this.db
            .prepare('INSERT INTO import_batches (reader, file_name, account_id, card_id, invoice_month) VALUES (?, ?, ?, ?, ?)')
            .run(statement.reader, analysis.fileName, analysis.accountId, analysis.cardId, analysis.invoiceMonth).lastInsertRowid
        )
        const { touched } = withDeferredBalanceChecks(() => {
          for (const { choice, row, line } of chosen) {
            try {
              const record = this.write(choice, line, analysis)
              this.db
                .prepare(
                  `INSERT INTO import_items (batch_id, external_id, date, amount_cents, raw_text, record_type, record_id, undo_data)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
                )
                .run(id, line.externalId, line.date, line.amountCents, line.description, record.type, record.id, record.undo ?? null)
              this.learn(choice, row, shortText(purchaseName(line)))
            } catch (err) {
              throw this.lineError(err, line)
            }
          }
        })
        assertBalanceRules(this.accountsRepo, touched)
        return id
      })
      return { batchId, created: chosen.length }
    } catch (err) {
      // Nada foi gravado: o usuário pode corrigir a escolha na mesma prévia.
      if (err instanceof DomainError) this.pending = { ...pending, fingerprint: this.fingerprint() }
      throw err
    }
  }

  private write(choice: StatementRowChoice, line: StatementLine, analysis: StatementAnalysis): { type: RecordType; id: number; undo?: string } {
    const amountCents = Math.abs(line.amountCents)
    const description = shortText(purchaseName(line))
    const category = (): number => {
      if (choice.categoryId == null) throw new DomainError('Escolha a categoria.')
      return choice.categoryId
    }
    switch (choice.type) {
      case 'compra': {
        const { number, count } = line.installment ?? { number: 1, count: 1 }
        const id = this.svc.cards.createPurchase({
          cardId: analysis.cardId!,
          description,
          totalCents: amountCents * count,
          categoryId: category(),
          purchaseDate: line.date,
          installmentCount: count,
          paidInstallmentsBefore: number - 1,
          firstInvoiceMonth: analysis.invoiceMonth,
          notes: number > 1 ? `Entrou pela parcela ${number}/${count}. O banco não informa a data da compra.` : null
        })
        return { type: 'compra', id }
      }
      case 'ajustar_parcela': {
        // A compra é a que a análise encontrou; a interface não escolhe outra.
        const id = analysis.rows.find((r) => r.id === line.id)!.purchaseId!
        const before = this.svc.cards.adjustInstallments(id, amountCents)
        return { type: 'parcela', id, undo: JSON.stringify({ amountCents: before }) }
      }
      case 'estorno': {
        const id = this.svc.cards.createCredit({
          cardId: analysis.cardId!,
          description,
          amountCents,
          categoryId: category(),
          date: line.date,
          invoiceMonth: analysis.invoiceMonth
        })
        return { type: 'credito', id }
      }
      case 'receita':
      case 'despesa': {
        const id = this.svc.transactions.create({
          kind: choice.type,
          description,
          amountCents,
          categoryId: category(),
          accountId: analysis.accountId,
          date: line.date,
          status: 'efetivada'
        })
        return { type: 'transacao', id }
      }
      case 'pagar_pendente': {
        // O pendente é o que a análise encontrou; a interface não pode trocar por outro.
        const pendingId = analysis.rows.find((r) => r.id === line.id)!.pendingId
        const before = pendingId == null ? null : this.transactionsRepo.find(pendingId)
        if (!before || choice.pendingId !== pendingId) throw new DomainError('Lançamento pendente não encontrado.')
        this.svc.transactions.settle({ id: before.id, accountId: analysis.accountId!, date: line.date })
        return { type: 'pendente_pago', id: before.id, undo: JSON.stringify({ accountId: before.accountId, date: before.date }) }
      }
      case 'transferencia': {
        if (choice.otherAccountId == null) throw new DomainError('Escolha a outra conta da transferência.')
        const out = line.amountCents < 0
        const id = this.svc.transfers.create({
          fromAccountId: out ? analysis.accountId! : choice.otherAccountId,
          toAccountId: out ? choice.otherAccountId : analysis.accountId!,
          amountCents,
          date: line.date,
          description
        })
        return { type: 'transferencia', id }
      }
      case 'pagamento_fatura': {
        if (choice.invoiceId == null) throw new DomainError('Escolha a fatura que foi paga.')
        const id = this.svc.cards.payInvoice({ invoiceId: choice.invoiceId, accountId: analysis.accountId!, amountCents, date: line.date }, true)
        return { type: 'pagamento_fatura', id }
      }
      case 'investimento': {
        if (choice.investmentId == null) throw new DomainError('Escolha o investimento.')
        const id = this.svc.investments.addTransaction({
          investmentId: choice.investmentId,
          kind: line.amountCents < 0 ? 'aplicacao' : 'resgate',
          accountId: analysis.accountId,
          amountCents,
          date: line.date,
          notes: description
        })
        return { type: 'investimento', id }
      }
    }
  }

  /** Aprende só o que o usuário escolheu diferente da sugestão (ou sem sugestão). */
  private learn(choice: StatementRowChoice, row: StatementRow, name: string): void {
    if (choice.categoryId == null || choice.categoryId === row.suggestion?.categoryId) return
    if (choice.type === 'receita') this.svc.rules.learn(name, 'receita', choice.categoryId)
    else if (choice.type === 'despesa' || choice.type === 'compra' || choice.type === 'estorno')
      this.svc.rules.learn(name, 'despesa', choice.categoryId)
  }

  private lineError(err: unknown, line: StatementLine): unknown {
    const message = err instanceof DomainError ? err.message : err instanceof ZodError ? (err.issues[0]?.message ?? 'dados inválidos') : null
    return message == null
      ? err
      : new DomainError(`Nada foi importado. ${formatDateBR(line.date)} · ${shortText(line.description)}: ${message}`)
  }

  /* ------------------------------------------------------------ Desfazer */

  listBatches(): ImportBatchView[] {
    const rows = this.db
      .prepare(
        `SELECT b.id, b.file_name, b.account_id, b.invoice_month, b.created_at, COALESCE(a.name, c.name) AS target_name,
                (SELECT COUNT(*) FROM import_items it WHERE it.batch_id = b.id) AS items
           FROM import_batches b
           LEFT JOIN accounts a ON a.id = b.account_id
           LEFT JOIN credit_cards c ON c.id = b.card_id
          ORDER BY b.id DESC`
      )
      .all() as Array<{
      id: number
      file_name: string
      account_id: number | null
      invoice_month: string | null
      created_at: string
      target_name: string
      items: number
    }>
    return rows.map((r) => ({
      id: r.id,
      fileName: r.file_name,
      targetName: r.target_name,
      target: r.account_id != null ? 'conta' : 'cartao',
      invoiceMonth: r.invoice_month,
      createdAt: r.created_at,
      itemCount: r.items
    }))
  }

  /**
   * Apaga tudo o que a importação criou e devolve os pendentes ao que eram. Ou
   * desfaz inteira, ou não muda nada. O que o usuário já excluiu é pulado; as
   * categorias aprendidas continuam.
   */
  undo(batchId: number): { removed: number } {
    if (!this.db.prepare('SELECT 1 FROM import_batches WHERE id = ?').get(batchId)) throw new DomainError('Importação não encontrada.')
    const items = this.db
      .prepare('SELECT date, raw_text, record_type, record_id, undo_data FROM import_items WHERE batch_id = ? ORDER BY id DESC')
      .all(batchId) as Array<{ date: string; raw_text: string; record_type: RecordType; record_id: number; undo_data: string | null }>
    return transaction(this.db, () => {
      let removed = 0
      const { touched } = withDeferredBalanceChecks(() => {
        for (const item of items) {
          if (!this.recordExists(item.record_type, item.record_id)) continue
          try {
            this.undoItem(item.record_type, item.record_id, item.undo_data)
          } catch (err) {
            if (!(err instanceof DomainError)) throw err
            throw new DomainError(`Não deu para desfazer e nada mudou. ${formatDateBR(item.date)} · ${shortText(item.raw_text)}: ${err.message}`)
          }
          removed++
        }
      })
      assertBalanceRules(this.accountsRepo, touched)
      this.db.prepare('DELETE FROM import_batches WHERE id = ?').run(batchId)
      return { removed }
    })
  }

  private undoItem(type: RecordType, id: number, undoData: string | null): void {
    switch (type) {
      case 'transacao':
        return this.svc.transactions.delete(id)
      case 'pendente_pago': {
        const t = this.transactionsRepo.find(id)!
        // O usuário já voltou para pendente por conta própria.
        if (t.status === 'pendente') return
        const before = JSON.parse(undoData!) as { accountId: number | null; date: string }
        return this.svc.transactions.update(id, {
          kind: t.kind as 'receita' | 'despesa',
          description: t.description,
          amountCents: t.amountCents,
          categoryId: t.categoryId!,
          accountId: before.accountId,
          date: before.date,
          dueDate: t.dueDate,
          paymentMethod: t.paymentMethod,
          status: 'pendente',
          merchant: t.merchant,
          notes: t.notes
        })
      }
      case 'transferencia':
        return this.svc.transfers.delete(id)
      case 'pagamento_fatura':
        return this.svc.cards.deletePayment(id)
      case 'investimento':
        return this.svc.investments.deleteTransaction(id)
      case 'compra':
        return this.svc.cards.deletePurchase(id)
      case 'parcela':
        this.svc.cards.adjustInstallments(id, (JSON.parse(undoData!) as { amountCents: number }).amountCents)
        return
      case 'credito':
        return this.svc.cards.deleteCredit(id)
    }
  }

  private fingerprint(): number {
    return (this.db.prepare('SELECT total_changes() AS c').get() as { c: number }).c
  }
}
