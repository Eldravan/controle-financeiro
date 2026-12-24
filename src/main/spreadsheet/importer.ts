/**
 * Execução da importação. Grava pelos MESMOS services do app (mesmas regras de
 * negócio, mesmas funções de parcelas e faturas), linha a linha, cada uma no seu
 * savepoint: uma linha com erro é desfeita sozinha e vira um problema na lista.
 *
 * O chamador decide o que fazer com o resultado:
 *  - análise: roda tudo dentro de uma transação e desfaz no final (nada gravado);
 *  - importação: roda de novo, igual, e só confirma se o resultado bater com a análise.
 *
 * A checagem de saldo negativo (dinheiro físico e VA/VR) é feita uma vez, no fim,
 * sobre o saldo final: a ordem das linhas na planilha não deve importar.
 */
import { ZodError } from 'zod'
import { COLOR_PALETTE, cannotGoNegative, type AccountType, type CategoryIcon, type PaymentMethod } from '@shared/domain'
import { DomainError } from '@shared/errors'
import { formatDateBR } from '@shared/date'
import { formatBRL } from '@shared/money'
import type { InvestmentType } from '@shared/schemas/investments'
import type { SpreadsheetDuplicate, SpreadsheetProblem } from '@shared/schemas/spreadsheet'
import { transaction, type Db } from '../db/connection'
import { withDeferredBalanceChecks } from '../services/guards'
import type { AccountService } from '../services/accountService'
import type { CardService } from '../services/cardService'
import type { CategoryService } from '../services/categoryService'
import type { DebtService } from '../services/debtService'
import type { InvestmentService } from '../services/investmentService'
import type { TransactionService } from '../services/transactionService'
import type { TransferService } from '../services/transferService'
import { norm } from './cells'
import { SHEETS, SHEET_BY_KEY, type SheetKey } from './layout'
import type { ParsedRow, ParsedWorkbook } from './reader'

export interface ImporterServices {
  accounts: AccountService
  categories: CategoryService
  cards: CardService
  transactions: TransactionService
  transfers: TransferService
  debts: DebtService
  investments: InvestmentService
}

export interface SheetCounts {
  created: number
  reused: number
  duplicates: number
  errors: number
}

export interface RunOutcome {
  problems: SpreadsheetProblem[]
  duplicates: SpreadsheetDuplicate[]
  counts: Record<SheetKey, SheetCounts>
  /** Linhas com erro: "<aba>:<linha>". */
  failedRows: Set<string>
  totalCreated: number
}

type V = Record<string, unknown>
const s = (v: V, k: string): string | null => (v[k] as string | null) ?? null
const n = (v: V, k: string): number | null => (v[k] as number | null) ?? null
const b = (v: V, k: string): boolean | null => (v[k] as boolean | null) ?? null

const rowId = (sheet: SheetKey, row: number): string => `${sheet}:${row}`

interface Entity {
  id: number
  /** Linha da planilha que criou o cadastro (null = já existia no app). */
  row: number | null
}

/** Nomes de cadastro (contas, cartões, dívidas, investimentos) → id. */
class Registry {
  private readonly ok = new Map<string, Entity>()
  private readonly failed = new Map<string, number>()
  readonly sheetRows = new Map<string, number>()

  constructor(
    private readonly sheet: SheetKey,
    private readonly noun: string,
    existing: Array<{ id: number; name: string }>
  ) {
    for (const e of existing) if (!this.ok.has(norm(e.name))) this.ok.set(norm(e.name), { id: e.id, row: null })
  }

  existing(name: string): Entity | undefined {
    const e = this.ok.get(norm(name))
    return e && e.row == null ? e : undefined
  }
  add(name: string, id: number, row: number): void {
    this.ok.set(norm(name), { id, row })
  }
  fail(name: string, row: number): void {
    if (!this.ok.has(norm(name))) this.failed.set(norm(name), row)
  }
  get(name: string): Entity | undefined {
    return this.ok.get(norm(name))
  }
  /** Mensagem de referência quebrada. */
  missing(name: string): string {
    const failedRow = this.failed.get(norm(name))
    const tab = SHEET_BY_KEY[this.sheet].name
    if (failedRow != null) return `${this.noun} "${name}" está com erro na aba ${tab} (linha ${failedRow}); corrija lá primeiro`
    return `${this.noun} "${name}" não existe na aba ${tab} nem no app`
  }
}

/** Contagem de registros já existentes no app, para marcar possíveis duplicados. */
class Multiset {
  private readonly m = new Map<string, number>()
  add(key: string): void {
    this.m.set(key, (this.m.get(key) ?? 0) + 1)
  }
  take(key: string): boolean {
    const c = this.m.get(key) ?? 0
    if (c <= 0) return false
    this.m.set(key, c - 1)
    return true
  }
}

const brDate = (iso: string): string => formatDateBR(iso)
const brMonth = (key: string): string => `${key.slice(5, 7)}/${key.slice(0, 4)}`

export class Importer {
  private readonly problems: SpreadsheetProblem[] = []
  private readonly duplicates: SpreadsheetDuplicate[] = []
  private readonly failedRows = new Set<string>()
  private readonly counts = Object.fromEntries(
    SHEETS.map((d) => [d.key, { created: 0, reused: 0, duplicates: 0, errors: 0 }])
  ) as Record<SheetKey, SheetCounts>

  constructor(
    private readonly db: Db,
    private readonly svc: ImporterServices,
    private readonly parsed: ParsedWorkbook,
    private readonly includeDuplicates: ReadonlySet<string>
  ) {}

  run(): RunOutcome {
    this.problems.push(...this.parsed.problems)
    const { touched, result: ctx } = withDeferredBalanceChecks(() => this.execute())
    this.checkFinalBalances(touched, ctx.accounts)
    const totalCreated = Object.values(this.counts).reduce((t, c) => t + c.created, 0)
    return { problems: this.problems, duplicates: this.duplicates, counts: this.counts, failedRows: this.failedRows, totalCreated }
  }

  /* ---------------------------------------------------------- utilitários */

  private rows(sheet: SheetKey): ParsedRow[] {
    return this.parsed.sheets[sheet].rows
  }

  private error(sheet: SheetKey, row: number, column: string | null, message: string, blocking = false): void {
    const msg = message.charAt(0).toUpperCase() + message.slice(1)
    this.problems.push({ sheet: SHEET_BY_KEY[sheet].name, row, column, message: msg.endsWith('.') ? msg : `${msg}.`, blocking })
    const id = rowId(sheet, row)
    if (!this.failedRows.has(id)) {
      this.failedRows.add(id)
      this.counts[sheet].errors++
    }
  }

  private header(sheet: SheetKey, colKey: string): string {
    return SHEET_BY_KEY[sheet].columns.find((c) => c.key === colKey)?.header ?? colKey
  }

  /** Linhas sem erro de conversão; as com erro viram problemas. */
  private validRows(sheet: SheetKey): ParsedRow[] {
    const out: ParsedRow[] = []
    for (const r of this.rows(sheet)) {
      if (r.errors.length) for (const e of r.errors) this.error(sheet, r.row, e.column, e.message)
      else out.push(r)
    }
    return out
  }

  /**
   * Executa fn num savepoint. Erro de regra de negócio ou validação vira problema
   * da linha (com a coluna, quando dá para saber) e a linha é desfeita.
   */
  private attempt<T>(sheet: SheetKey, row: number, fields: Record<string, string>, fn: () => T): { value: T } | undefined {
    try {
      return { value: transaction(this.db, fn) }
    } catch (err) {
      if (err instanceof DomainError) {
        this.error(sheet, row, null, err.message)
      } else if (err instanceof ZodError) {
        const issue = err.issues[0]
        const field = issue?.path.find((p) => typeof p === 'string' && fields[p]) as string | undefined
        this.error(sheet, row, field ? this.header(sheet, fields[field]!) : null, issue?.message ?? 'Dado inválido')
      } else if (err instanceof Error && (err as { code?: string }).code === 'ERR_SQLITE_ERROR') {
        this.error(sheet, row, null, `dado não aceito pelo banco (${err.message})`)
      } else {
        throw err
      }
      return undefined
    }
  }

  /** true = linha é possível duplicado e deve ficar de fora. */
  private duplicate(sheet: SheetKey, row: number, set: Multiset, key: string, description: string): boolean {
    if (!set.take(key)) return false
    const id = rowId(sheet, row)
    this.duplicates.push({ id, sheet: SHEET_BY_KEY[sheet].name, row, description })
    this.counts[sheet].duplicates++
    return !this.includeDuplicates.has(id)
  }

  private created(sheet: SheetKey): void {
    this.counts[sheet].created++
  }

  /* ------------------------------------------------------------ execução */

  private execute() {
    const db = this.db
    const all = <T>(sql: string): T[] => db.prepare(sql).all() as T[]

    // Situação do app ANTES da importação (para reaproveitar e achar duplicados).
    const accounts = new Registry('contas', 'a conta', all(`SELECT id, name FROM accounts ORDER BY id`))
    const cards = new Registry('cartoes', 'o cartão', all(`SELECT id, name FROM credit_cards ORDER BY id`))
    const debts = new Registry('dividas', 'a dívida', all(`SELECT id, name FROM debts ORDER BY id`))
    const investments = new Registry('investimentos', 'o investimento', all(`SELECT id, name FROM investments ORDER BY id`))
    const categories = new Map<string, number>()
    for (const c of all<{ id: number; name: string; kind: string }>(`SELECT id, name, kind FROM categories ORDER BY id`)) {
      const k = `${c.kind}|${norm(c.name)}`
      if (!categories.has(k)) categories.set(k, c.id)
    }
    const debtInfo = new Map(
      all<{ id: number; balance_date: string }>(`SELECT id, balance_date FROM debts`).map((d) => [d.id, d.balance_date])
    )

    const dupTx = new Multiset()
    for (const t of all<{ date: string; amount_cents: number; description: string; account_id: number | null }>(
      `SELECT date, amount_cents, description, account_id FROM transactions`
    ))
      dupTx.add(`${t.date}|${t.amount_cents}|${norm(t.description)}|${t.account_id ?? ''}`)
    const dupPurchase = new Multiset()
    for (const p of all<{ purchase_date: string; total_cents: number; description: string; card_id: number }>(
      `SELECT purchase_date, total_cents, description, card_id FROM credit_card_purchases`
    ))
      dupPurchase.add(`${p.purchase_date}|${p.total_cents}|${norm(p.description)}|${p.card_id}`)
    const dupTransfer = new Multiset()
    for (const t of all<{ date: string; amount_cents: number; from_account_id: number; to_account_id: number }>(
      `SELECT date, amount_cents, from_account_id, to_account_id FROM transfers`
    ))
      dupTransfer.add(`${t.date}|${t.amount_cents}|${t.from_account_id}|${t.to_account_id}`)
    const dupInvoicePay = new Multiset()
    for (const p of all<{ date: string; amount_cents: number; card_id: number; reference_month: string }>(
      `SELECT p.date, p.amount_cents, i.card_id, i.reference_month FROM invoice_payments p JOIN invoices i ON i.id = p.invoice_id`
    ))
      dupInvoicePay.add(`${p.date}|${p.amount_cents}|${p.card_id}|${p.reference_month}`)
    const dupCredit = new Multiset()
    for (const k of all<{ date: string; amount_cents: number; description: string; card_id: number }>(
      `SELECT k.date, k.amount_cents, k.description, i.card_id FROM invoice_credits k JOIN invoices i ON i.id = k.invoice_id`
    ))
      dupCredit.add(`${k.date}|${k.amount_cents}|${norm(k.description)}|${k.card_id}`)
    const dupDebtPay = new Multiset()
    for (const p of all<{ date: string; amount_cents: number; debt_id: number }>(`SELECT date, amount_cents, debt_id FROM debt_payments`))
      dupDebtPay.add(`${p.date}|${p.amount_cents}|${p.debt_id}`)
    const dupInvTx = new Multiset()
    for (const t of all<{ date: string; amount_cents: number; investment_id: number; kind: string }>(
      `SELECT date, amount_cents, investment_id, kind FROM investment_transactions`
    ))
      dupInvTx.add(`${t.date}|${t.amount_cents}|${t.investment_id}|${t.kind}`)
    const dupValuation = new Multiset()
    for (const v of all<{ date: string; investment_id: number }>(`SELECT date, investment_id FROM investment_valuations`))
      dupValuation.add(`${v.investment_id}|${v.date}`)

    /* --- Categorias --- */
    const seenCategory = new Map<string, number>()
    let paletteIdx = 0
    const nextColor = (): string => COLOR_PALETTE[paletteIdx++ % COLOR_PALETTE.length]!
    for (const r of this.validRows('categorias')) {
      const v = r.values
      const name = s(v, 'nome')!
      const kind = s(v, 'tipo') as 'receita' | 'despesa'
      const key = `${kind}|${norm(name)}`
      if (seenCategory.has(key)) {
        this.error('categorias', r.row, this.header('categorias', 'nome'), `categoria repetida (já está na linha ${seenCategory.get(key)})`)
        continue
      }
      seenCategory.set(key, r.row)
      if (categories.has(key)) {
        this.counts.categorias.reused++
        continue
      }
      const id = this.attempt('categorias', r.row, { name: 'nome', color: 'cor', icon: 'icone' }, () =>
        this.svc.categories.create({
          name,
          kind,
          color: s(v, 'cor') ?? nextColor(),
          icon: (s(v, 'icone') ?? 'tag') as CategoryIcon,
          food: b(v, 'alimentacao') ?? false
        })
      )?.value.id
      if (id != null) {
        categories.set(key, id)
        this.created('categorias')
      }
    }
    const category = (sheet: SheetKey, r: ParsedRow, name: string, kind: 'receita' | 'despesa'): number | undefined => {
      const id = categories.get(`${kind}|${norm(name)}`)
      if (id != null) return id
      const other = categories.get(`${kind === 'receita' ? 'despesa' : 'receita'}|${norm(name)}`)
      this.error(
        sheet,
        r.row,
        this.header(sheet, 'categoria'),
        other != null
          ? `a categoria "${name}" é de ${kind === 'receita' ? 'despesas' : 'receitas'}; escolha uma categoria de ${kind === 'receita' ? 'receita' : 'despesa'}`
          : `a categoria "${name}" não existe na aba Categorias nem no app`
      )
      return undefined
    }

    /* --- Cadastros: contas, cartões, dívidas, investimentos --- */
    const toArchive: Array<{ sheet: SheetKey; row: number; run: () => void }> = []
    const register = (
      sheet: SheetKey,
      reg: Registry,
      fields: Record<string, string>,
      create: (v: V, row: ParsedRow) => number,
      archive?: (id: number) => void
    ): void => {
      const seen = new Map<string, number>()
      for (const r of this.rows(sheet)) {
        const name = s(r.values, 'nome')
        if (r.errors.length) {
          for (const e of r.errors) this.error(sheet, r.row, e.column, e.message)
          if (name) reg.fail(name, r.row)
          continue
        }
        if (seen.has(norm(name!))) {
          this.error(sheet, r.row, this.header(sheet, 'nome'), `nome repetido (já está na linha ${seen.get(norm(name!))}); use nomes diferentes`)
          continue
        }
        seen.set(norm(name!), r.row)
        if (reg.existing(name!)) {
          this.counts[sheet].reused++
          continue
        }
        const id = this.attempt(sheet, r.row, fields, () => create(r.values, r))?.value
        if (id == null) {
          reg.fail(name!, r.row)
          continue
        }
        reg.add(name!, id, r.row)
        reg.sheetRows.set(String(id), r.row)
        this.created(sheet)
        if (archive && (b(r.values, 'arquivada') || b(r.values, 'arquivado'))) toArchive.push({ sheet, row: r.row, run: () => archive(id) })
      }
    }

    register(
      'contas',
      accounts,
      {
        name: 'nome',
        institution: 'instituicao',
        color: 'cor',
        notes: 'observacoes',
        monthlyCreditCents: 'creditoMensal',
        creditDay: 'diaCredito',
        nature: 'natureza'
      },
      (v) => {
        const type = s(v, 'tipo') as AccountType
        return this.svc.accounts.create({
          name: s(v, 'nome')!,
          institution: s(v, 'instituicao'),
          type,
          nature: type === 'outra' ? ((s(v, 'natureza') as 'convencional' | 'beneficio' | null) ?? undefined) : undefined,
          initialBalanceCents: n(v, 'saldoInicial')!,
          initialBalanceDate: s(v, 'dataSaldo')!,
          color: s(v, 'cor') ?? nextColor(),
          notes: s(v, 'observacoes'),
          monthlyCreditCents: n(v, 'creditoMensal'),
          creditDay: n(v, 'diaCredito')
        }).id
      },
      (id) => this.svc.accounts.setArchived(id, true)
    )

    register(
      'cartoes',
      cards,
      { name: 'nome', institution: 'instituicao', color: 'cor', notes: 'observacoes', limitCents: 'limite', closingDay: 'diaFechamento', dueDay: 'diaVencimento' },
      (v) =>
        this.svc.cards.create({
          name: s(v, 'nome')!,
          institution: s(v, 'instituicao'),
          limitCents: n(v, 'limite')!,
          closingDay: n(v, 'diaFechamento')!,
          dueDay: n(v, 'diaVencimento')!,
          color: s(v, 'cor') ?? nextColor(),
          notes: s(v, 'observacoes')
        }).id,
      (id) => this.svc.cards.setArchived(id, true)
    )

    register(
      'dividas',
      debts,
      {
        name: 'nome',
        creditor: 'credor',
        originalAmountCents: 'valorOriginal',
        balanceCents: 'saldo',
        balanceDate: 'dataSaldo',
        contractDate: 'dataContrato',
        dueDate: 'vencimentoFinal',
        installmentCount: 'totalParcelas',
        installmentCents: 'valorParcela',
        paidInstallmentsBefore: 'parcelasPagasAntes',
        monthlyInterestBp: 'juros',
        notes: 'observacoes'
      },
      (v) => {
        const d = this.svc.debts.create({
          name: s(v, 'nome')!,
          creditor: s(v, 'credor'),
          originalAmountCents: n(v, 'valorOriginal')!,
          balanceCents: n(v, 'saldo')!,
          balanceDate: s(v, 'dataSaldo')!,
          monthlyInterestBp: n(v, 'juros'),
          contractDate: s(v, 'dataContrato')!,
          dueDate: s(v, 'vencimentoFinal'),
          installmentCount: n(v, 'totalParcelas'),
          installmentCents: n(v, 'valorParcela'),
          paidInstallmentsBefore: n(v, 'parcelasPagasAntes') ?? 0,
          status: (s(v, 'situacao') as 'ativa' | 'renegociada' | null) ?? 'ativa',
          notes: s(v, 'observacoes')
        })
        debtInfo.set(d.id, d.balanceDate)
        return d.id
      }
    )

    register(
      'investimentos',
      investments,
      { name: 'nome', institution: 'instituicao', applicationDate: 'dataAplicacao', notes: 'observacoes' },
      (v) =>
        this.svc.investments.create({
          name: s(v, 'nome')!,
          institution: s(v, 'instituicao'),
          type: s(v, 'tipo') as InvestmentType,
          applicationDate: s(v, 'dataAplicacao')!,
          notes: s(v, 'observacoes'),
          initialAmountCents: 0
        }).id,
      (id) => this.svc.investments.setArchived(id, true)
    )

    const ref = (sheet: SheetKey, r: ParsedRow, colKey: string, reg: Registry): number | null | undefined => {
      const name = s(r.values, colKey)
      if (name == null) return null
      const e = reg.get(name)
      if (e) return e.id
      this.error(sheet, r.row, this.header(sheet, colKey), reg.missing(name))
      return undefined
    }

    /* --- Compras no cartão (antes dos pagamentos de fatura) --- */
    for (const r of this.validRows('compras')) {
      const v = r.values
      const cardId = ref('compras', r, 'cartao', cards)
      const categoryId = category('compras', r, s(v, 'categoria')!, 'despesa')
      if (cardId == null || categoryId == null) continue
      const date = s(v, 'data')!
      const total = n(v, 'valorTotal')!
      const desc = s(v, 'descricao')!
      if (this.duplicate('compras', r.row, dupPurchase, `${date}|${total}|${norm(desc)}|${cardId}`, `${brDate(date)} · ${desc} · ${formatBRL(total)} · ${s(v, 'cartao')}`))
        continue
      const ok = this.attempt(
        'compras',
        r.row,
        { description: 'descricao', totalCents: 'valorTotal', installmentCount: 'parcelas', paidInstallmentsBefore: 'parcelasPagas', firstInvoiceMonth: 'primeiraFatura', firstInstallmentCents: 'primeiraParcela', notes: 'observacoes', purchaseDate: 'data' },
        () =>
          this.svc.cards.createPurchase({
            cardId,
            description: desc,
            totalCents: total,
            categoryId,
            purchaseDate: date,
            installmentCount: n(v, 'parcelas')!,
            paidInstallmentsBefore: n(v, 'parcelasPagas') ?? 0,
            firstInvoiceMonth: s(v, 'primeiraFatura'),
            firstInstallmentCents: n(v, 'primeiraParcela'),
            notes: s(v, 'observacoes')
          })
      )
      if (ok != null) this.created('compras')
    }

    /* --- Pagamentos de dívida já incluídos no saldo devedor (vêm antes dos outros) --- */
    const debtPayRows = this.validRows('pagamentosDivida')
    const included = (r: ParsedRow, debtId: number): boolean => {
      const explicit = b(r.values, 'jaNoSaldo')
      if (explicit != null) return explicit
      const balanceDate = debtInfo.get(debtId)
      return balanceDate != null && s(r.values, 'data')! <= balanceDate
    }
    const resolvedDebtPays: Array<{ r: ParsedRow; debtId: number; included: boolean }> = []
    for (const r of debtPayRows) {
      const debtId = ref('pagamentosDivida', r, 'divida', debts)
      const accountId = ref('pagamentosDivida', r, 'conta', accounts)
      if (debtId == null || accountId === undefined) continue
      resolvedDebtPays.push({ r, debtId, included: included(r, debtId) })
    }
    const payDebt = (r: ParsedRow, debtId: number, inc: boolean): void => {
      const v = r.values
      const date = s(v, 'data')!
      const amount = n(v, 'valor')!
      if (this.duplicate('pagamentosDivida', r.row, dupDebtPay, `${date}|${amount}|${debtId}`, `${brDate(date)} · ${s(v, 'divida')} · ${formatBRL(amount)}`))
        return
      const debtRow = debts.get(s(v, 'divida')!)!
      if (inc && debtRow.row == null) {
        this.error(
          'pagamentosDivida',
          r.row,
          this.header('pagamentosDivida', 'jaNoSaldo'),
          `a dívida "${s(v, 'divida')}" já existia no app; pagamentos novos dela não podem ser marcados como já incluídos no saldo devedor`
        )
        return
      }
      const accountId = ref('pagamentosDivida', r, 'conta', accounts) ?? null
      const ok = this.attempt(
        'pagamentosDivida',
        r.row,
        { amountCents: 'valor', principalCents: 'abatido', notes: 'observacoes', date: 'data' },
        () =>
          this.svc.debts.importPayment(
            { debtId, accountId, amountCents: amount, principalCents: n(v, 'abatido'), date, notes: s(v, 'observacoes') },
            { includedInBalance: inc, installmentNumber: n(v, 'parcela') ?? undefined }
          )
      )
      if (ok != null) this.created('pagamentosDivida')
    }
    for (const p of resolvedDebtPays) if (p.included) payDebt(p.r, p.debtId, true)

    /* --- Linha do tempo: tudo que mexe em saldo, em ordem de data --- */
    interface Event {
      date: string
      seq: number
      run: () => void
    }
    const events: Event[] = []
    const seqOf = (sheet: SheetKey, i: number): number => SHEETS.findIndex((d) => d.key === sheet) * 1_000_000 + i

    this.validRows('lancamentos').forEach((r, i) => {
      events.push({ date: s(r.values, 'data')!, seq: seqOf('lancamentos', i), run: () => this.importTransaction(r, accounts, category, ref, dupTx) })
    })
    this.validRows('transferencias').forEach((r, i) => {
      events.push({
        date: s(r.values, 'data')!,
        seq: seqOf('transferencias', i),
        run: () => {
          const v = r.values
          const from = ref('transferencias', r, 'de', accounts)
          const to = ref('transferencias', r, 'para', accounts)
          if (from == null || to == null) return
          const date = s(v, 'data')!
          const amount = n(v, 'valor')!
          if (this.duplicate('transferencias', r.row, dupTransfer, `${date}|${amount}|${from}|${to}`, `${brDate(date)} · ${s(v, 'de')} → ${s(v, 'para')} · ${formatBRL(amount)}`))
            return
          const ok = this.attempt('transferencias', r.row, { amountCents: 'valor', description: 'descricao', date: 'data' }, () =>
            this.svc.transfers.create({ fromAccountId: from, toAccountId: to, amountCents: amount, date, description: s(v, 'descricao') })
          )
          if (ok != null) this.created('transferencias')
        }
      })
    })
    this.validRows('pagamentosFatura').forEach((r, i) => {
      events.push({
        date: s(r.values, 'data')!,
        seq: seqOf('pagamentosFatura', i),
        run: () => {
          const v = r.values
          const cardId = ref('pagamentosFatura', r, 'cartao', cards)
          const accountId = ref('pagamentosFatura', r, 'conta', accounts)
          if (cardId == null || accountId == null) return
          const date = s(v, 'data')!
          const month = s(v, 'fatura')!
          const amount = n(v, 'valor')!
          if (
            this.duplicate('pagamentosFatura', r.row, dupInvoicePay, `${date}|${amount}|${cardId}|${month}`, `${brDate(date)} · ${s(v, 'cartao')} · fatura ${brMonth(month)} · ${formatBRL(amount)}`)
          )
            return
          const inv = db.prepare('SELECT id FROM invoices WHERE card_id = ? AND reference_month = ?').get(cardId, month) as { id: number } | undefined
          if (!inv) {
            this.error('pagamentosFatura', r.row, this.header('pagamentosFatura', 'fatura'), `o cartão "${s(v, 'cartao')}" não tem fatura com vencimento em ${brMonth(month)} (nenhuma compra cai nela)`)
            return
          }
          const ok = this.attempt('pagamentosFatura', r.row, { amountCents: 'valor', date: 'data' }, () =>
            this.svc.cards.payInvoice({ invoiceId: inv.id, accountId, amountCents: amount, date }, true)
          )
          if (ok != null) this.created('pagamentosFatura')
        }
      })
    })
    resolvedDebtPays.forEach((p, i) => {
      if (!p.included) events.push({ date: s(p.r.values, 'data')!, seq: seqOf('pagamentosDivida', i), run: () => payDebt(p.r, p.debtId, false) })
    })

    const invMoves = this.validRows('movInvestimentos')
    invMoves.forEach((r, i) => {
      events.push({
        date: s(r.values, 'data')!,
        seq: seqOf('movInvestimentos', i),
        run: () => {
          const v = r.values
          const investmentId = ref('movInvestimentos', r, 'investimento', investments)
          const accountId = ref('movInvestimentos', r, 'conta', accounts)
          if (investmentId == null || accountId === undefined) return
          const date = s(v, 'data')!
          const amount = n(v, 'valor')!
          const kind = s(v, 'tipo') as 'aplicacao' | 'resgate'
          if (
            this.duplicate('movInvestimentos', r.row, dupInvTx, `${date}|${amount}|${investmentId}|${kind}`, `${brDate(date)} · ${s(v, 'investimento')} · ${kind === 'aplicacao' ? 'Aplicação' : 'Resgate'} · ${formatBRL(amount)}`)
          )
            return
          const ok = this.attempt('movInvestimentos', r.row, { amountCents: 'valor', notes: 'observacoes', date: 'data' }, () =>
            this.svc.investments.addTransaction({ investmentId, kind, accountId, amountCents: amount, date, notes: s(v, 'observacoes') })
          )
          if (ok != null) this.created('movInvestimentos')
        }
      })
    })
    this.validRows('valoresInvestimentos').forEach((r, i) => {
      const v = r.values
      const date = s(v, 'data')!
      const name = s(v, 'investimento')!
      // Posição na linha do tempo: depois das N movimentações do mesmo dia já incluídas no valor.
      const sameDay = invMoves
        .map((m, j) => ({ m, seq: seqOf('movInvestimentos', j) }))
        .filter(({ m }) => s(m.values, 'data') === date && norm(s(m.values, 'investimento')!) === norm(name))
      const nIncluded = n(v, 'incluidasMesmoDia')
      let seq = seqOf('valoresInvestimentos', i)
      if (sameDay.length) {
        if (nIncluded == null || nIncluded >= sameDay.length) seq = sameDay[sameDay.length - 1]!.seq + 0.5
        else if (nIncluded === 0) seq = sameDay[0]!.seq - 0.5
        else seq = sameDay[nIncluded - 1]!.seq + 0.5
      }
      events.push({
        date,
        seq,
        run: () => {
          const investmentId = ref('valoresInvestimentos', r, 'investimento', investments)
          if (investmentId == null) return
          const amount = n(v, 'valor')!
          if (this.duplicate('valoresInvestimentos', r.row, dupValuation, `${investmentId}|${date}`, `${brDate(date)} · ${name} · ${formatBRL(amount)}`)) return
          const ok = this.attempt('valoresInvestimentos', r.row, { valueCents: 'valor', date: 'data' }, () =>
            this.svc.investments.setValuation({ investmentId, date, valueCents: amount })
          )
          if (ok != null) this.created('valoresInvestimentos')
        }
      })
    })

    events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.seq - b.seq))
    for (const e of events) e.run()

    /* --- Estornos no cartão: depois dos pagamentos, porque o estorno pode ter vindo numa fatura já paga --- */
    for (const r of this.validRows('estornos')) {
      const v = r.values
      const cardId = ref('estornos', r, 'cartao', cards)
      const categoryId = category('estornos', r, s(v, 'categoria')!, 'despesa')
      if (cardId == null || categoryId == null) continue
      const date = s(v, 'data')!
      const amount = n(v, 'valor')!
      const desc = s(v, 'descricao')!
      if (this.duplicate('estornos', r.row, dupCredit, `${date}|${amount}|${norm(desc)}|${cardId}`, `${brDate(date)} · ${desc} · ${formatBRL(amount)} · ${s(v, 'cartao')}`))
        continue
      const ok = this.attempt(
        'estornos',
        r.row,
        { description: 'descricao', amountCents: 'valor', invoiceMonth: 'fatura', notes: 'observacoes', date: 'data' },
        () =>
          this.svc.cards.createCredit({
            cardId,
            description: desc,
            amountCents: amount,
            categoryId,
            date,
            invoiceMonth: s(v, 'fatura'),
            notes: s(v, 'observacoes')
          })
      )
      if (ok != null) this.created('estornos')
    }

    /* --- Arquivar o que veio arquivado (só no fim, com tudo lançado) --- */
    for (const a of toArchive) this.attempt(a.sheet, a.row, {}, a.run)

    return { accounts }
  }

  private importTransaction(
    r: ParsedRow,
    accounts: Registry,
    category: (sheet: SheetKey, r: ParsedRow, name: string, kind: 'receita' | 'despesa') => number | undefined,
    ref: (sheet: SheetKey, r: ParsedRow, colKey: string, reg: Registry) => number | null | undefined,
    dup: Multiset
  ): void {
    const S: SheetKey = 'lancamentos'
    const v = r.values
    const kind = s(v, 'tipo') as 'receita' | 'despesa' | 'credito_beneficio' | 'ajuste'
    const amount = n(v, 'valor')!
    const date = s(v, 'data')!
    const desc = s(v, 'descricao')!
    const status = s(v, 'status') as 'efetivada' | 'pendente'
    const valor = this.header(S, 'valor')

    if (kind !== 'ajuste' && amount <= 0) {
      this.error(S, r.row, valor, amount === 0 ? 'o valor deve ser maior que zero' : 'use valor positivo; só o "Ajuste de saldo" pode ser negativo')
      return
    }
    if (kind === 'ajuste' && amount === 0) {
      this.error(S, r.row, valor, 'o ajuste não pode ser zero')
      return
    }
    let categoryId: number | undefined
    if (kind === 'receita' || kind === 'despesa') {
      const catName = s(v, 'categoria')
      if (catName == null) {
        this.error(S, r.row, this.header(S, 'categoria'), `informe a categoria da ${kind}`)
        return
      }
      categoryId = category(S, r, catName, kind)
      if (categoryId == null) return
    } else {
      if (s(v, 'conta') == null) {
        this.error(S, r.row, this.header(S, 'conta'), kind === 'ajuste' ? 'informe a conta do ajuste' : 'informe a conta de VA/VR que recebeu o crédito')
        return
      }
      if (status === 'pendente') {
        this.error(S, r.row, this.header(S, 'status'), kind === 'ajuste' ? 'ajuste de saldo é sempre "Pago/recebido"' : 'crédito de VA/VR é sempre "Pago/recebido"')
        return
      }
    }
    const accountId = ref(S, r, 'conta', accounts)
    if (accountId === undefined) return

    const label = `${brDate(date)} · ${desc} · ${formatBRL(amount)}${s(v, 'conta') ? ` · ${s(v, 'conta')}` : ''}`
    if (this.duplicate(S, r.row, dup, `${date}|${amount}|${norm(desc)}|${accountId ?? ''}`, label)) return

    const fields = {
      description: 'descricao',
      amountCents: 'valor',
      date: 'data',
      dueDate: 'vencimento',
      merchant: 'estabelecimento',
      notes: 'observacoes',
      accountId: 'conta',
      categoryId: 'categoria'
    }
    const ok = this.attempt(S, r.row, fields, () => {
      if (kind === 'credito_beneficio') {
        return this.svc.transactions.createBenefitCredit({ accountId: accountId!, amountCents: amount, date, description: desc })
      }
      if (kind === 'ajuste') {
        return this.svc.accounts.addAdjustment({ accountId: accountId!, amountCents: amount, date, description: desc })
      }
      return this.svc.transactions.create({
        kind,
        description: desc,
        amountCents: amount,
        categoryId: categoryId!,
        accountId,
        date,
        dueDate: s(v, 'vencimento'),
        paymentMethod: s(v, 'formaPagamento') as PaymentMethod | null,
        status,
        merchant: s(v, 'estabelecimento'),
        notes: s(v, 'observacoes')
      })
    })
    if (ok != null) this.created(S)
  }

  /** Saldo final de dinheiro físico e VA/VR não pode ficar negativo. */
  private checkFinalBalances(touched: number[], accounts: Registry): void {
    for (const id of new Set(touched)) {
      let account
      try {
        account = this.svc.accounts.get(id)
      } catch {
        continue
      }
      if (!cannotGoNegative(account.type, account.nature) || account.balanceCents >= 0) continue
      const row = accounts.sheetRows.get(String(id))
      const message = `o saldo final de "${account.name}" ficaria ${formatBRL(account.balanceCents)}. Dinheiro físico e VA/VR não podem ficar negativos: confira as entradas e saídas dessa conta`
      if (row != null) this.error('contas', row, this.header('contas', 'saldoInicial'), message, true)
      else
        this.problems.push({
          sheet: SHEET_BY_KEY.contas.name,
          row: null,
          column: null,
          message: message.charAt(0).toUpperCase() + message.slice(1) + '.',
          blocking: true
        })
    }
  }
}
