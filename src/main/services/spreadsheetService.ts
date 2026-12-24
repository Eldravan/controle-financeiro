/**
 * Planilha Excel: modelo vazio para preencher, exportação e importação.
 *
 * Tudo é gerado em memória e devolvido como Buffer. Este serviço nunca grava
 * nem lê arquivos: isso é feito no processo principal, só no arquivo que o
 * usuário escolher na janela de salvar/abrir.
 */
import { ACCOUNT_TYPE_LABELS, PAYMENT_METHOD_LABELS, type AccountType, type PaymentMethod } from '@shared/domain'
import { formatDateBR } from '@shared/date'
import { INVESTMENT_TYPE_LABELS, type InvestmentType } from '@shared/schemas/investments'
import { randomUUID } from 'node:crypto'
import { DomainError } from '@shared/errors'
import {
  spreadsheetImportSchema,
  type SpreadsheetAnalysis,
  type SpreadsheetImportInput,
  type SpreadsheetImportResult
} from '@shared/schemas/spreadsheet'
import { transaction, type Db } from '../db/connection'
import { Importer, type ImporterServices, type RunOutcome } from '../spreadsheet/importer'
import { readWorkbook, type ParsedWorkbook } from '../spreadsheet/reader'
import { SHEETS } from '../spreadsheet/layout'
import {
  CATEGORY_KIND_LABELS,
  DEBT_STATUS_LABELS,
  INVESTMENT_TX_LABELS,
  NATURE_LABELS,
  NO,
  STATUS_LABELS,
  SUMMARY_SHEET_NAME,
  TRANSACTION_KIND_LABELS,
  YES
} from '../spreadsheet/layout'
import { buildWorkbook, type CellValue, type SheetRows } from '../spreadsheet/workbook'
import type { AccountService } from './accountService'
import type { PatrimonyService } from './patrimonyService'

const money = (cents: number | null | undefined): number | null => (cents == null ? null : cents / 100)
const date = (iso: string | null | undefined): Date | null => (iso ? new Date(`${iso}T00:00:00Z`) : null)
const month = (key: string | null | undefined): Date | null => (key ? new Date(`${key}-01T00:00:00Z`) : null)
const yesNo = (v: number | boolean): string => (v ? YES : NO)
const blank = (s: string | null | undefined): string | null => (s == null || s === '' ? null : s)

/**
 * Garante nomes únicos para as referências entre abas. Nomes repetidos ganham
 * " (2)", " (3)"… e ficam registrados para aparecer no Resumo.
 */
class NameBook {
  private readonly byId = new Map<number, string>()
  readonly renamed: Array<{ original: string; exported: string }> = []

  constructor(rows: Array<{ id: number; name: string }>) {
    const used = new Set<string>()
    for (const { id, name } of rows) {
      let candidate = name
      let n = 2
      while (used.has(candidate.toLocaleLowerCase('pt-BR'))) candidate = `${name} (${n++})`
      used.add(candidate.toLocaleLowerCase('pt-BR'))
      if (candidate !== name) this.renamed.push({ original: name, exported: candidate })
      this.byId.set(id, candidate)
    }
  }

  get(id: number | null | undefined): string | null {
    return id == null ? null : (this.byId.get(id) ?? null)
  }
}

export interface SpreadsheetDeps extends ImporterServices {
  accounts: AccountService
  patrimony: PatrimonyService
}

/** Validade da análise: depois disso, é preciso analisar de novo. */
const ANALYSIS_TTL_MS = 30 * 60 * 1000

interface PendingImport {
  token: string
  parsed: ParsedWorkbook
  outcome: RunOutcome
  /** Total de alterações no banco logo após a análise: se mudar, a análise ficou velha. */
  fingerprint: number
  expiresAt: number
}

class Rollback extends Error {}

export class SpreadsheetService {
  constructor(
    private readonly db: Db,
    private readonly today: () => string,
    private readonly deps: SpreadsheetDeps
  ) {}

  /** Só a última análise vale; ela fica apenas na memória do processo principal. */
  private pending: PendingImport | null = null

  /**
   * Etapa 1 da importação: lê a planilha e simula a importação inteira dentro de
   * uma transação que é desfeita no fim. Nada é gravado. Devolve o resumo, os
   * problemas, os possíveis duplicados e um token de uso único.
   */
  async analyze(buffer: Uint8Array, fileName: string): Promise<SpreadsheetAnalysis> {
    this.pending = null
    const parsed = await readWorkbook(buffer)
    const outcome = this.simulate(parsed, new Set())
    const token = randomUUID()
    this.pending = { token, parsed, outcome, fingerprint: this.fingerprint(), expiresAt: Date.now() + ANALYSIS_TTL_MS }

    const errors = outcome.problems.length > 0
    const blocking = outcome.problems.some((p) => p.blocking)
    return {
      token,
      fileName,
      sheets: SHEETS.map((d) => ({ sheet: d.name, ...outcome.counts[d.key] })).filter(
        (x) => x.created + x.reused + x.duplicates + x.errors > 0
      ),
      problems: outcome.problems,
      duplicates: outcome.duplicates,
      totalCreated: outcome.totalCreated,
      canImport: !errors && (outcome.totalCreated > 0 || outcome.duplicates.length > 0),
      canImportValidOnly: errors && !blocking && outcome.totalCreated > 0
    }
  }

  /**
   * Etapa 2: grava, numa única transação, exatamente o que a análise mostrou.
   * Só aceita o token da última análise; se o banco mudou desde então, ou se o
   * resultado não bater, nada é gravado.
   */
  import(input: SpreadsheetImportInput): SpreadsheetImportResult {
    const data = spreadsheetImportSchema.parse(input)
    const pending = this.pending
    if (!pending || pending.token !== data.token) throw new DomainError('Esta análise não vale mais. Escolha a planilha de novo.')
    this.pending = null
    if (Date.now() > pending.expiresAt) throw new DomainError('A análise expirou. Escolha a planilha de novo.')
    if (this.fingerprint() !== pending.fingerprint) {
      throw new DomainError('Os dados do app mudaram depois da análise. Escolha a planilha de novo para analisar outra vez.')
    }
    const before = pending.outcome
    if (before.problems.some((p) => p.blocking)) throw new DomainError('A planilha tem erros que impedem a importação.')
    if (before.problems.length > 0 && !data.onlyValid) throw new DomainError('Corrija os erros da planilha antes de importar.')
    const known = new Set(before.duplicates.map((d) => d.id))
    const include = new Set(data.includeDuplicates.filter((id) => known.has(id)))

    const outcome = transaction(this.db, () => {
      const result = new Importer(this.db, this.deps, pending.parsed, include).run()
      const fresh = [...result.failedRows].filter((id) => !before.failedRows.has(id))
      if (result.problems.some((p) => p.blocking) || fresh.length > 0) {
        const first = result.problems.find((p) => p.blocking || (p.row != null && fresh.length > 0)) ?? result.problems[0]
        throw new DomainError(
          `A importação foi cancelada e nada foi gravado: incluir os duplicados marcados gerou um erro novo${first ? ` (${first.sheet}, linha ${first.row ?? '-'}: ${first.message})` : ''}. Analise de novo.`
        )
      }
      return result
    })
    return {
      totalCreated: outcome.totalCreated,
      sheets: SHEETS.map((d) => ({ sheet: d.name, created: outcome.counts[d.key].created })).filter((x) => x.created > 0)
    }
  }

  /** Descarta a análise pendente (ex.: o usuário cancelou a prévia). */
  cancelImport(): void {
    this.pending = null
  }

  private simulate(parsed: ParsedWorkbook, include: Set<string>): RunOutcome {
    let outcome: RunOutcome | undefined
    try {
      transaction(this.db, () => {
        outcome = new Importer(this.db, this.deps, parsed, include).run()
        throw new Rollback()
      })
    } catch (err) {
      if (!(err instanceof Rollback)) throw err
    }
    return outcome!
  }

  private fingerprint(): number {
    return (this.db.prepare('SELECT total_changes() AS c').get() as { c: number }).c
  }

  /** Modelo vazio, com as categorias padrão já preenchidas. */
  async template(): Promise<Buffer> {
    const categories = this.db
      .prepare(`SELECT name, kind, food, color, icon FROM categories WHERE is_default = 1 ORDER BY kind DESC, id`)
      .all() as Array<{ name: string; kind: 'receita' | 'despesa'; food: number; color: string; icon: string }>
    return buildWorkbook({
      mode: 'modelo',
      rows: {
        categorias: categories.map((c) => [c.name, CATEGORY_KIND_LABELS[c.kind], yesNo(c.food), c.color, c.icon])
      }
    })
  }

  /** Todos os dados do app, no mesmo layout do modelo, mais a aba Resumo. */
  async export(): Promise<Buffer> {
    const { rows, renamed } = this.collect()
    const today = this.today()
    return buildWorkbook({
      mode: 'exportacao',
      rows,
      exportedAt: formatDateBR(today),
      extra: async (wb) => {
        const ws = wb.addWorksheet(SUMMARY_SHEET_NAME, {
          properties: { tabColor: { argb: 'FF0F172A' } },
          views: [{ showGridLines: false }]
        })
        ws.getColumn(1).width = 3
        ws.getColumn(2).width = 40
        ws.getColumn(3).width = 22
        ws.getColumn(4).width = 18
        const MONEY = '"R$" #,##0.00;[Red]-"R$" #,##0.00'
        let r = 2
        const put = (b: CellValue, c: CellValue = null, d: CellValue = null, o: { bold?: boolean; size?: number; fill?: string } = {}): void => {
          const row = ws.getRow(r++)
          ;[b, c, d].forEach((v, i) => {
            const cell = row.getCell(i + 2)
            cell.value = v
            cell.font = { name: 'Calibri', size: o.size ?? 11, bold: o.bold, color: { argb: o.fill ? 'FFFFFFFF' : 'FF0F172A' } }
            if (o.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${o.fill}` } }
            if (typeof v === 'number') cell.numFmt = MONEY
          })
        }
        put(`Resumo em ${formatDateBR(today)}`, null, null, { bold: true, size: 16 })
        put('Só para consulta: o app ignora esta aba ao importar.', null, null)
        r++
        put('Conta', 'Tipo', 'Saldo atual', { bold: true, fill: '1D4ED8' })
        for (const a of this.deps.accounts.list()) {
          put(a.archived ? `${a.name} (arquivada)` : a.name, ACCOUNT_TYPE_LABELS[a.type], money(a.balanceCents))
        }
        r++
        const p = this.deps.patrimony.current()
        put('Patrimônio', null, 'Valor', { bold: true, fill: '1D4ED8' })
        put('Dinheiro disponível (bancos + dinheiro físico)', null, money(p.cashCents))
        put('VA/VR', null, money(p.benefitCents))
        put('Investimentos', null, money(p.investmentsCents))
        put('Dívidas', null, money(-p.debtsCents))
        put('Cartões a pagar', null, money(-p.cardsCents))
        put('Patrimônio líquido', null, money(p.netWorthCents), { bold: true })
        if (renamed.length) {
          r++
          put('Nomes repetidos ajustados nesta planilha', 'Nome no app', null, { bold: true, fill: 'F59E0B' })
          for (const n of renamed) put(n.exported, n.original)
        }
        await ws.protect('', { selectLockedCells: true, selectUnlockedCells: true })
      }
    })
  }

  /** Lê o banco e monta as linhas de cada aba (mesma ordem de colunas do layout). */
  private collect(): { rows: SheetRows; renamed: Array<{ original: string; exported: string }> } {
    const all = <T>(sql: string): T[] => this.db.prepare(sql).all() as T[]

    const accounts = all<{
      id: number
      name: string
      institution: string | null
      type: AccountType
      nature: 'convencional' | 'beneficio'
      initial_balance_cents: number
      initial_balance_date: string
      color: string
      notes: string | null
      monthly_credit_cents: number | null
      credit_day: number | null
      archived: number
    }>(`SELECT * FROM accounts ORDER BY id`)
    const cards = all<{
      id: number
      name: string
      institution: string | null
      limit_cents: number
      closing_day: number
      due_day: number
      color: string
      notes: string | null
      archived: number
    }>(`SELECT * FROM credit_cards ORDER BY id`)
    const categories = all<{ id: number; name: string; kind: 'receita' | 'despesa'; color: string; icon: string; food: number }>(
      `SELECT * FROM categories ORDER BY kind DESC, id`
    )
    const debts = all<{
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
      status: 'ativa' | 'renegociada' | 'quitada'
      notes: string | null
      balance_mark_payment_id: number
    }>(`SELECT * FROM debts ORDER BY id`)
    const investments = all<{
      id: number
      name: string
      institution: string | null
      type: InvestmentType
      application_date: string
      notes: string | null
      archived: number
    }>(`SELECT * FROM investments ORDER BY id`)

    const accountNames = new NameBook(accounts)
    const cardNames = new NameBook(cards)
    const debtNames = new NameBook(debts)
    const investmentNames = new NameBook(investments)
    // Categorias: o nome é único por tipo, e cada aba sabe o tipo que espera.
    const categoryName = new Map(categories.map((c) => [c.id, c.name]))

    const rows: SheetRows = {}

    rows.contas = accounts.map((a) => [
      accountNames.get(a.id),
      ACCOUNT_TYPE_LABELS[a.type],
      money(a.initial_balance_cents),
      date(a.initial_balance_date),
      blank(a.institution),
      a.type === 'outra' ? NATURE_LABELS[a.nature] : null,
      money(a.monthly_credit_cents),
      a.credit_day,
      a.color,
      blank(a.notes),
      a.archived ? YES : null
    ])

    rows.cartoes = cards.map((c) => [
      cardNames.get(c.id),
      money(c.limit_cents),
      c.closing_day,
      c.due_day,
      blank(c.institution),
      c.color,
      blank(c.notes),
      c.archived ? YES : null
    ])

    rows.categorias = categories.map((c) => [c.name, CATEGORY_KIND_LABELS[c.kind], yesNo(c.food), c.color, c.icon])

    rows.lancamentos = all<{
      kind: keyof typeof TRANSACTION_KIND_LABELS
      description: string
      amount_cents: number
      category_id: number | null
      account_id: number | null
      date: string
      due_date: string | null
      payment_method: PaymentMethod | null
      status: 'efetivada' | 'pendente'
      merchant: string | null
      notes: string | null
    }>(`SELECT * FROM transactions ORDER BY date, id`).map((t) => [
      date(t.date),
      TRANSACTION_KIND_LABELS[t.kind],
      t.description,
      money(t.amount_cents),
      t.category_id == null ? null : (categoryName.get(t.category_id) ?? null),
      accountNames.get(t.account_id),
      STATUS_LABELS[t.status],
      date(t.due_date),
      t.payment_method ? PAYMENT_METHOD_LABELS[t.payment_method] : null,
      blank(t.merchant),
      blank(t.notes)
    ])

    // Compras em que o banco pôs a sobra dos centavos toda na 1ª parcela.
    const firstOf = new Map(
      all<{ id: number; first: number }>(
        `SELECT p.id, f.amount_cents AS first
           FROM credit_card_purchases p JOIN installments f ON f.purchase_id = p.id AND f.number = 1
          WHERE p.installment_count > 1
            AND f.amount_cents - (SELECT MIN(amount_cents) FROM installments WHERE purchase_id = p.id AND number > 1) NOT IN (0, 1)
            AND (SELECT COUNT(DISTINCT amount_cents) FROM installments WHERE purchase_id = p.id AND number > 1) = 1`
      ).map((r) => [r.id, r.first])
    )
    rows.compras = all<{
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
    }>(`SELECT * FROM credit_card_purchases ORDER BY purchase_date, id`).map((p) => [
      date(p.purchase_date),
      cardNames.get(p.card_id),
      p.description,
      money(p.total_cents),
      p.installment_count,
      p.paid_installments_before > 0 ? p.paid_installments_before : null,
      categoryName.get(p.category_id) ?? null,
      month(p.first_invoice_month),
      blank(p.notes),
      money(firstOf.get(p.id))
    ])

    rows.transferencias = all<{ from_account_id: number; to_account_id: number; amount_cents: number; date: string; description: string | null }>(
      `SELECT * FROM transfers ORDER BY date, id`
    ).map((t) => [date(t.date), accountNames.get(t.from_account_id), accountNames.get(t.to_account_id), money(t.amount_cents), blank(t.description)])

    rows.pagamentosFatura = all<{ date: string; card_id: number; reference_month: string; account_id: number; amount_cents: number }>(
      `SELECT p.date, i.card_id, i.reference_month, p.account_id, p.amount_cents
         FROM invoice_payments p JOIN invoices i ON i.id = p.invoice_id
        ORDER BY p.date, p.id`
    ).map((p) => [date(p.date), cardNames.get(p.card_id), month(p.reference_month), accountNames.get(p.account_id), money(p.amount_cents)])

    rows.estornos = all<{
      date: string
      card_id: number
      description: string
      amount_cents: number
      category_id: number
      reference_month: string
      notes: string | null
    }>(
      `SELECT k.*, i.card_id, i.reference_month FROM invoice_credits k JOIN invoices i ON i.id = k.invoice_id ORDER BY k.date, k.id`
    ).map((k) => [
      date(k.date),
      cardNames.get(k.card_id),
      k.description,
      money(k.amount_cents),
      categoryName.get(k.category_id) ?? null,
      month(k.reference_month),
      blank(k.notes)
    ])

    rows.dividas = debts.map((d) => [
      debtNames.get(d.id),
      money(d.original_amount_cents),
      money(d.balance_cents),
      date(d.balance_date),
      date(d.contract_date),
      blank(d.creditor),
      d.monthly_interest_bp == null ? null : d.monthly_interest_bp / 100,
      date(d.due_date),
      d.installment_count,
      money(d.installment_cents),
      d.paid_installments_before || null,
      d.status === 'renegociada' ? DEBT_STATUS_LABELS.renegociada : DEBT_STATUS_LABELS.ativa,
      blank(d.notes)
    ])

    const markOf = new Map(debts.map((d) => [d.id, d.balance_mark_payment_id]))
    rows.pagamentosDivida = all<{
      id: number
      debt_id: number
      account_id: number | null
      amount_cents: number
      principal_cents: number
      installment_number: number | null
      date: string
      notes: string | null
    }>(
      `SELECT p.* FROM debt_payments p JOIN debts d ON d.id = p.debt_id
        ORDER BY p.debt_id, (p.id <= d.balance_mark_payment_id) DESC, p.date, p.id`
    ).map((p) => [
      date(p.date),
      debtNames.get(p.debt_id),
      money(p.amount_cents),
      money(p.principal_cents),
      accountNames.get(p.account_id),
      p.installment_number,
      // Explícito para a ida e volta: a importação não precisa adivinhar pela data.
      p.id <= (markOf.get(p.debt_id) ?? 0) ? YES : NO,
      blank(p.notes)
    ])

    rows.investimentos = investments.map((i) => [
      investmentNames.get(i.id),
      INVESTMENT_TYPE_LABELS[i.type],
      date(i.application_date),
      blank(i.institution),
      blank(i.notes),
      i.archived ? YES : null
    ])

    const invTx = all<{
      id: number
      investment_id: number
      kind: 'aplicacao' | 'resgate'
      account_id: number | null
      amount_cents: number
      date: string
      notes: string | null
    }>(`SELECT * FROM investment_transactions ORDER BY date, id`)
    rows.movInvestimentos = invTx.map((t) => [
      date(t.date),
      investmentNames.get(t.investment_id),
      INVESTMENT_TX_LABELS[t.kind],
      money(t.amount_cents),
      accountNames.get(t.account_id),
      blank(t.notes)
    ])

    rows.valoresInvestimentos = all<{ investment_id: number; date: string; value_cents: number; tx_mark: number }>(
      `SELECT investment_id, date, value_cents, tx_mark FROM investment_valuations ORDER BY date, id`
    ).map((v) => {
      // Movimentações do mesmo dia: quantas (na ordem de cadastro) já estavam no valor.
      const sameDay = invTx.filter((t) => t.investment_id === v.investment_id && t.date === v.date)
      const included = sameDay.filter((t) => t.id <= v.tx_mark).length
      return [date(v.date), investmentNames.get(v.investment_id), money(v.value_cents), included === sameDay.length ? null : included]
    })

    const renamed = [...accountNames.renamed, ...cardNames.renamed, ...debtNames.renamed, ...investmentNames.renamed]
    return { rows, renamed }
  }
}
