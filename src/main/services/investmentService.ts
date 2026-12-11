import { DomainError } from '@shared/errors'
import { formatBRL } from '@shared/money'
import { formatDateBR } from '@shared/date'
import {
  INVESTMENT_TYPES,
  investmentCreateSchema,
  investmentInputSchema,
  investmentTxSchema,
  valuationSchema,
  type InvestmentCreateInput,
  type InvestmentDetail,
  type InvestmentInput,
  type InvestmentsSummary,
  type InvestmentTxInput,
  type InvestmentType,
  type InvestmentView,
  type ValuationInput
} from '@shared/schemas/investments'
import { transaction, type Db } from '../db/connection'
import { AccountsRepo } from '../repositories/accountsRepo'
import { assertBalanceRules, requireAccount, requireActive, requireDateOnOrAfterStart } from './guards'

interface InvRow {
  id: number
  name: string
  institution: string | null
  type: InvestmentType
  application_date: string
  notes: string | null
  archived: number
}
interface TxRow {
  id: number
  investment_id: number
  kind: 'aplicacao' | 'resgate'
  account_id: number | null
  account_name: string | null
  amount_cents: number
  date: string
  notes: string | null
}
interface ValRow {
  id: number
  investment_id: number
  date: string
  value_cents: number
  tx_mark: number
}

const signed = (t: TxRow): number => (t.kind === 'aplicacao' ? t.amount_cents : -t.amount_cents)

/**
 * Valor de um investimento numa data: a última avaliação informada até a data,
 * somada às aplicações e descontados os resgates feitos depois dela.
 * Sem avaliação, vale o líquido aplicado. Movimentações do mesmo dia da avaliação
 * contam só se foram registradas depois dela.
 */
export function valueAt(txs: TxRow[], vals: ValRow[], date: string): number {
  let last: ValRow | null = null
  for (const v of vals) if (v.date <= date && (!last || v.date >= last.date)) last = v
  let value = last?.value_cents ?? 0
  for (const t of txs) {
    if (t.date > date) continue
    if (!last || t.date > last.date || (t.date === last.date && t.id > last.tx_mark)) value += signed(t)
  }
  return value
}

/**
 * Investimentos. Aplicar tira dinheiro da conta e resgatar devolve: nenhum dos dois é
 * despesa ou receita. O rendimento aparece apenas na diferença entre o valor atual
 * (informado pelo usuário) e o que foi aplicado.
 */
export class InvestmentService {
  private readonly accounts: AccountsRepo

  constructor(
    private readonly db: Db,
    private readonly today: () => string
  ) {
    this.accounts = new AccountsRepo(db)
  }

  list(): InvestmentView[] {
    const rows = this.db.prepare('SELECT * FROM investments').all() as unknown as InvRow[]
    const txs = this.allTx()
    const vals = this.allVals()
    return rows
      .map((r) => this.toView(r, txs.get(r.id) ?? [], vals.get(r.id) ?? []))
      .sort((a, b) => Number(a.archived) - Number(b.archived) || b.currentValueCents - a.currentValueCents)
  }

  get(id: number): InvestmentView {
    const r = this.require(id)
    return this.toView(r, this.txOf(id), this.valsOf(id))
  }

  detail(id: number): InvestmentDetail {
    const r = this.require(id)
    const txs = this.txOf(id)
    const vals = this.valsOf(id)
    return {
      investment: this.toView(r, txs, vals),
      transactions: [...txs].reverse().map((t) => ({
        id: t.id,
        kind: t.kind,
        accountId: t.account_id,
        accountName: t.account_name,
        amountCents: t.amount_cents,
        date: t.date,
        notes: t.notes
      })),
      valuations: [...vals].reverse().map((v) => ({ id: v.id, date: v.date, valueCents: v.value_cents }))
    }
  }

  summary(): InvestmentsSummary {
    const list = this.list().filter((i) => !i.archived || i.currentValueCents > 0)
    const applied = list.reduce((s, i) => s + i.appliedCents, 0)
    const redeemed = list.reduce((s, i) => s + i.redeemedCents, 0)
    const current = list.reduce((s, i) => s + i.currentValueCents, 0)
    const profit = current + redeemed - applied
    const byTypeMap = new Map<InvestmentType, number>()
    for (const i of list) byTypeMap.set(i.type, (byTypeMap.get(i.type) ?? 0) + Math.max(0, i.currentValueCents))
    const positive = [...byTypeMap.values()].reduce((s, v) => s + v, 0)
    return {
      appliedCents: applied,
      netInvestedCents: applied - redeemed,
      currentValueCents: current,
      profitCents: profit,
      profitBp: applied > 0 ? Math.round((profit / applied) * 10_000) : null,
      byType: INVESTMENT_TYPES.filter((t) => (byTypeMap.get(t) ?? 0) > 0)
        .map((t) => ({
          type: t,
          currentValueCents: byTypeMap.get(t)!,
          percent: positive > 0 ? (byTypeMap.get(t)! / positive) * 100 : 0
        }))
        .sort((a, b) => b.currentValueCents - a.currentValueCents)
    }
  }

  /** Soma do valor de todos os investimentos numa data (para a evolução patrimonial). */
  totalAt(date: string): number {
    const txs = this.allTx()
    const vals = this.allVals()
    const ids = (this.db.prepare('SELECT id FROM investments').all() as Array<{ id: number }>).map((r) => r.id)
    return ids.reduce((s, id) => s + valueAt(txs.get(id) ?? [], vals.get(id) ?? [], date), 0)
  }

  create(input: InvestmentCreateInput): InvestmentView {
    const data = investmentCreateSchema.parse(input)
    this.assertUniqueName(data.name, null)
    return transaction(this.db, () => {
      const id = Number(
        this.db
          .prepare('INSERT INTO investments (name, institution, type, application_date, notes) VALUES (?, ?, ?, ?, ?)')
          .run(data.name, data.institution, data.type, data.applicationDate, data.notes).lastInsertRowid
      )
      if (data.initialAmountCents > 0) {
        this.addTransaction({
          investmentId: id,
          kind: 'aplicacao',
          accountId: data.initialAccountId,
          amountCents: data.initialAmountCents,
          date: data.applicationDate,
          notes: data.initialAccountId == null ? 'Saldo já investido antes do app' : null
        })
      } else if (data.initialAccountId != null) {
        throw new DomainError('Informe o valor da aplicação inicial ou deixe a conta em branco.')
      }
      return this.get(id)
    })
  }

  update(id: number, input: InvestmentInput): InvestmentView {
    this.require(id)
    const data = investmentInputSchema.parse(input)
    this.assertUniqueName(data.name, id)
    this.db
      .prepare(
        `UPDATE investments SET name = ?, institution = ?, type = ?, application_date = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`
      )
      .run(data.name, data.institution, data.type, data.applicationDate, data.notes, id)
    return this.get(id)
  }

  setArchived(id: number, archived: boolean): void {
    const inv = this.get(id)
    if (archived && inv.currentValueCents !== 0) {
      throw new DomainError(
        `"${inv.name}" ainda vale ${formatBRL(inv.currentValueCents)}. Resgate o valor ou informe o valor atual zerado antes de arquivar.`
      )
    }
    this.db.prepare(`UPDATE investments SET archived = ?, updated_at = datetime('now') WHERE id = ?`).run(archived ? 1 : 0, id)
  }

  delete(id: number): void {
    const inv = this.get(id)
    const linked = this.txOf(id).filter((t) => t.account_id != null).length
    if (linked > 0) {
      throw new DomainError(
        `"${inv.name}" tem ${linked} ${linked === 1 ? 'movimentação ligada' : 'movimentações ligadas'} a contas. Exclua essas aplicações/resgates primeiro ou arquive o investimento.`
      )
    }
    this.db.prepare('DELETE FROM investments WHERE id = ?').run(id)
  }

  /** Registra aplicação ou resgate. */
  addTransaction(input: InvestmentTxInput): number {
    const data = investmentTxSchema.parse(input)
    const inv = this.require(data.investmentId)
    if (inv.archived) throw new DomainError(`"${inv.name}" está arquivado. Reative-o para movimentar.`)

    if (data.accountId != null) {
      const account = requireAccount(this.accounts, data.accountId)
      if (account.nature === 'beneficio') {
        throw new DomainError('Saldo de VA/VR não pode ser aplicado em investimentos nem receber resgates.')
      }
      requireActive(account)
      requireDateOnOrAfterStart(account, data.date)
    }

    return transaction(this.db, () => {
      if (data.kind === 'resgate') {
        const available = valueAt(this.txOf(inv.id), this.valsOf(inv.id), data.date)
        if (data.amountCents > available) {
          throw new DomainError(
            `O resgate é maior que o valor do investimento em ${formatDateBR(data.date)} (${formatBRL(available)}). Atualize o valor atual antes, se ele rendeu.`
          )
        }
      }
      const id = Number(
        this.db
          .prepare('INSERT INTO investment_transactions (investment_id, kind, account_id, amount_cents, date, notes) VALUES (?, ?, ?, ?, ?, ?)')
          .run(inv.id, data.kind, data.accountId, data.amountCents, data.date, data.notes).lastInsertRowid
      )
      if (this.get(inv.id).currentValueCents < 0) {
        throw new DomainError('O resgate deixaria o investimento com valor negativo.')
      }
      assertBalanceRules(this.accounts, [data.accountId])
      return id
    })
  }

  deleteTransaction(id: number): void {
    const t = this.db.prepare('SELECT * FROM investment_transactions WHERE id = ?').get(id) as unknown as TxRow | undefined
    if (!t) throw new DomainError('Movimentação não encontrada.')
    transaction(this.db, () => {
      this.db.prepare('DELETE FROM investment_transactions WHERE id = ?').run(id)
      if (this.get(t.investment_id).currentValueCents < 0) {
        throw new DomainError('Excluir esta aplicação deixaria o investimento com valor negativo. Exclua antes os resgates ligados a ela.')
      }
      assertBalanceRules(this.accounts, [t.account_id])
    })
  }

  /** Informa o valor de mercado numa data (substitui a avaliação do mesmo dia). */
  setValuation(input: ValuationInput): void {
    const data = valuationSchema.parse(input)
    const inv = this.require(data.investmentId)
    if (data.date > this.today()) throw new DomainError('O valor atual não pode ter data futura.')
    if (data.date < inv.application_date) {
      throw new DomainError(`A data do valor é anterior à aplicação inicial (${formatDateBR(inv.application_date)}).`)
    }
    const mark = (
      this.db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM investment_transactions WHERE investment_id = ?').get(inv.id) as { m: number }
    ).m
    this.db
      .prepare(
        `INSERT INTO investment_valuations (investment_id, date, value_cents, tx_mark) VALUES (?, ?, ?, ?)
         ON CONFLICT (investment_id, date) DO UPDATE SET value_cents = excluded.value_cents, tx_mark = excluded.tx_mark,
                                                         updated_at = datetime('now')`
      )
      .run(inv.id, data.date, data.valueCents, mark)
  }

  deleteValuation(id: number): void {
    const r = this.db.prepare('DELETE FROM investment_valuations WHERE id = ?').run(id)
    if (r.changes === 0) throw new DomainError('Avaliação não encontrada.')
  }

  /* ------------------------------------------------------------ Internos */

  private toView(r: InvRow, txs: TxRow[], vals: ValRow[]): InvestmentView {
    let applied = 0
    let redeemed = 0
    for (const t of txs) {
      if (t.kind === 'aplicacao') applied += t.amount_cents
      else redeemed += t.amount_cents
    }
    const current = valueAt(txs, vals, '9999-12-31')
    const profit = current + redeemed - applied
    const last = vals.length > 0 ? vals[vals.length - 1]!.date : null
    return {
      id: r.id,
      name: r.name,
      institution: r.institution,
      type: r.type,
      applicationDate: r.application_date,
      notes: r.notes,
      archived: r.archived === 1,
      appliedCents: applied,
      redeemedCents: redeemed,
      netInvestedCents: applied - redeemed,
      currentValueCents: current,
      profitCents: profit,
      profitBp: applied > 0 ? Math.round((profit / applied) * 10_000) : null,
      lastValuationDate: last
    }
  }

  private txOf(id: number): TxRow[] {
    return this.db
      .prepare(
        `SELECT t.*, a.name AS account_name FROM investment_transactions t
           LEFT JOIN accounts a ON a.id = t.account_id
          WHERE t.investment_id = ? ORDER BY t.date, t.id`
      )
      .all(id) as unknown as TxRow[]
  }
  private valsOf(id: number): ValRow[] {
    return this.db
      .prepare('SELECT * FROM investment_valuations WHERE investment_id = ? ORDER BY date, id')
      .all(id) as unknown as ValRow[]
  }
  private allTx(): Map<number, TxRow[]> {
    const rows = this.db
      .prepare(
        `SELECT t.*, a.name AS account_name FROM investment_transactions t
           LEFT JOIN accounts a ON a.id = t.account_id ORDER BY t.date, t.id`
      )
      .all() as unknown as TxRow[]
    return groupBy(rows)
  }
  private allVals(): Map<number, ValRow[]> {
    return groupBy(this.db.prepare('SELECT * FROM investment_valuations ORDER BY date, id').all() as unknown as ValRow[])
  }

  private assertUniqueName(name: string, selfId: number | null): void {
    const rows = this.db.prepare('SELECT id, name FROM investments').all() as Array<{ id: number; name: string }>
    const key = name.trim().toLocaleLowerCase('pt-BR')
    const clash = rows.find((r) => r.id !== selfId && r.name.trim().toLocaleLowerCase('pt-BR') === key)
    if (clash) throw new DomainError(`Já existe um investimento chamado "${clash.name}".`)
  }

  private require(id: number): InvRow {
    const r = this.db.prepare('SELECT * FROM investments WHERE id = ?').get(id) as unknown as InvRow | undefined
    if (!r) throw new DomainError('Investimento não encontrado.')
    return r
  }
}

function groupBy<T extends { investment_id: number }>(rows: T[]): Map<number, T[]> {
  const m = new Map<number, T[]>()
  for (const r of rows) {
    const list = m.get(r.investment_id)
    if (list) list.push(r)
    else m.set(r.investment_id, [r])
  }
  return m
}
