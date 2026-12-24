/**
 * Itaú: extrato da conta corrente em PDF.
 *
 * Desenho da tabela (repetida em cada página, da data mais nova para a mais velha):
 *
 *   Data        Lançamentos      Descrição            Valor (R$)   Saldo (R$)
 *   02/05/2026                                                       1.000,00   ← saldo daquele dia
 *   02/05/2026  COMPRA DÉBITO    LOJA INVENTADA           -10,00
 *                                CONTINUA AQUI
 *
 * Os valores são alinhados à direita, então a coluna sai da borda direita. Entre
 * dois saldos seguidos, a soma dos lançamentos tem de dar a diferença: é assim que
 * o app confirma que leu todos os valores e sinais certos.
 */
import { formatDateBR, parseDateBR } from '@shared/date'
import { DomainError } from '@shared/errors'
import type { PdfPage, PdfTextItem } from '@shared/pdf/extractText'
import { norm } from '../../spreadsheet/cells'
import { MAX_LINES } from '../limits'
import { parseCents } from '../text'
import type { LineHint, ParsedStatement, StatementCheck, StatementLine, StatementReader } from '../types'

const LABEL = 'Itaú · extrato da conta'
const COLUMNS = ['data', 'lancamentos', 'descricao', 'valor (r$)', 'saldo (r$)'] as const
/** Folga, em pontos, ao comparar posições. */
const SLACK = 6

interface Header {
  y: number
  type: number
  description: number
  amountRight: number
  balanceRight: number
}

interface Row {
  date: string
  type: string[]
  description: string[]
  amount: number | null
  balance: number | null
}

export const itauConta: StatementReader = {
  id: 'itau-conta',
  label: LABEL,

  recognizes(doc) {
    if (doc.kind !== 'pdf') return false
    const texts = doc.pages.flatMap((p) => p.items.map((i) => norm(i.text)))
    return texts.some((t) => t.includes('extrato conta corrente')) && texts.some((t) => /\bitau\b/.test(t)) && doc.pages.some((p) => findHeader(p) !== null)
  },

  read(doc) {
    if (doc.kind !== 'pdf') throw new DomainError('O app não reconhece este arquivo.')
    const rows = readRows(doc.pages)
    if (rows.length > MAX_LINES) throw new DomainError('O arquivo tem linhas demais. Baixe um período menor.')
    const holder = findHolder(doc.pages[0]!)
    const lines = rows.filter((r) => r.amount !== null).map((r, i) => toLine(r, i, holder))
    const balances = rows.filter((r) => r.balance !== null)
    const newest = balances.reduce<Row | null>((a, b) => (a && a.date >= b.date ? a : b), null)
    const [start, end] = findPeriod(doc.pages[0]!)
    return {
      reader: itauConta.id,
      label: LABEL,
      target: 'conta',
      currency: 'BRL',
      periodStart: start,
      periodEnd: end,
      invoiceMonth: null,
      closingDate: null,
      check: checkBalances(rows),
      closingBalance: newest ? { date: newest.date, cents: newest.balance! } : null,
      lines
    }
  }
}

function findHeader(page: PdfPage): Header | null {
  for (const first of page.items) {
    if (norm(first.text) !== COLUMNS[0]) continue
    const same = COLUMNS.map((c) => page.items.find((i) => norm(i.text) === c && Math.abs(i.y - first.y) < 2))
    if (same.some((i) => !i)) continue
    const [, type, description, amount, balance] = same as PdfTextItem[]
    return {
      y: first.y,
      type: type!.x,
      description: description!.x,
      amountRight: amount!.x + amount!.width,
      balanceRight: balance!.x + balance!.width
    }
  }
  return null
}

function readRows(pages: PdfPage[]): Row[] {
  const rows: Row[] = []
  for (const page of pages) {
    const h = findHeader(page)
    if (!h) continue
    const items = page.items.filter((i) => i.y > h.y + 2).sort((a, b) => a.y - b.y || a.x - b.x)
    const firstColumn = items.filter((i) => i.x < h.type - SLACK)
    // A tabela acaba no primeiro título fora do padrão ("data") na primeira coluna.
    const end = firstColumn.find((i) => parseDateBR(i.text.trim()) === null)
    const dates = firstColumn.filter((i) => !end || i.y < end.y - 1)
    const starts = dates.map((d) => ({ y: d.y, row: { date: parseDateBR(d.text.trim())!, type: [], description: [], amount: null, balance: null } as Row }))
    for (const item of items) {
      if (item.x < h.type - SLACK || (end && item.y >= end.y - 1)) continue
      // O texto da linha fica até 2 pontos abaixo da data; a continuação, mais abaixo.
      const target = starts.findLast((s) => s.y <= item.y + 3)
      if (!target) throw unreadable()
      place(item, target.row, h)
    }
    for (const { row } of starts) {
      const isBalance = row.balance !== null && row.amount === null && row.type.length === 0
      const isMovement = row.amount !== null && row.balance === null && row.type.length + row.description.length > 0
      if (!isBalance && !isMovement) throw unreadable(row.date)
      rows.push(row)
    }
    if (end) break
  }
  if (!rows.some((r) => r.amount !== null)) throw new DomainError('Este extrato não tem nenhuma movimentação.')
  return rows
}

function place(item: PdfTextItem, row: Row, h: Header): void {
  const text = item.text.replace(/\s+/g, ' ').trim()
  const right = item.x + item.width
  const inAmount = Math.abs(right - h.amountRight) < SLACK
  const inBalance = Math.abs(right - h.balanceRight) < SLACK
  if (/^[-+]?[\d.]*\d,\d{2}$/.test(text) && (inAmount || inBalance)) {
    const cents = parseCents(text, ',')
    const key = inAmount ? 'amount' : 'balance'
    if (cents === null || row[key] !== null) throw unreadable(row.date)
    row[key] = cents
    return
  }
  if (right > h.amountRight + SLACK) throw unreadable(row.date)
  if (item.x < h.description - SLACK) row.type.push(text)
  else row.description.push(text)
}

const unreadable = (date?: string): DomainError =>
  new DomainError(
    `O desenho deste extrato está diferente do que o app conhece${date ? ` (perto de ${formatDateBR(date)})` : ''}. Para não errar valores, nada foi lido.`
  )

function toLine(row: Row, index: number, holder: string | null): StatementLine {
  const type = row.type.join(' ')
  const description = row.description.join(' ')
  return {
    id: `${index + 1}`,
    date: row.date,
    description: [type, description].filter(Boolean).join(' '),
    title: description || null,
    amountCents: row.amount!,
    externalId: null,
    installment: null,
    hint: findHint(norm(type), norm(description), row.amount!, holder)
  }
}

function findHint(type: string, description: string, cents: number, holder: string | null): LineHint | null {
  const all = `${type} ${description}`
  const out = cents < 0
  if (/\baplicacao\b/.test(all) && out) return 'aplicacao'
  if (/^resgate\b/.test(type) && !out) return 'resgate'
  if (/^(?:tarifa|tar|iof|juros|encargos|multa)\b/.test(type) && out) return 'encargo'
  // O Nubank recebe a fatura do cartão em nome da instituição de pagamento dele.
  if (out && (/\bfatura\b|\bpagto cartao\b|\bpagamento cartao\b/.test(all) || /^nu pagamentos\b|\bnubank\b/.test(description))) return 'pagamento_fatura'
  if (/^saque\b/.test(type)) return 'transferencia_propria'
  if (holder && description === holder) return 'transferencia_propria'
  return null
}

/** Nome do titular, só para reconhecer dinheiro entre contas da mesma pessoa. Não é guardado. */
function findHolder(page: PdfPage): string | null {
  const cpf = page.items.find((i) => /^cpf\b/i.test(i.text.trim()))
  if (!cpf) return null
  const above = page.items.filter((i) => i.y < cpf.y && i.y > cpf.y - 30)
  const name = above.length === 1 ? norm(above[0]!.text) : ''
  return name.includes(' ') ? name : null
}

function findPeriod(page: PdfPage): [string | null, string | null] {
  for (const item of page.items) {
    const m = /(\d{2}\/\d{2}\/\d{4})\s+at[eé]\s+(\d{2}\/\d{2}\/\d{4})/i.exec(item.text)
    if (m) return [parseDateBR(m[1]!), parseDateBR(m[2]!)]
  }
  return [null, null]
}

/** Entre um saldo e o seguinte (mais antigo), os lançamentos têm de somar a diferença. */
function checkBalances(rows: Row[]): StatementCheck {
  const first = rows.findIndex((r) => r.balance !== null)
  const last = rows.findLastIndex((r) => r.balance !== null)
  if (first === last) return { status: 'sem_total' }
  let current = rows[first]!.balance!
  let moved = 0
  let wrong = 0
  // Lançamentos fora dos saldos impressos não têm como ser conferidos.
  const outside = first > 0 || last < rows.length - 1
  for (const r of rows.slice(first + 1)) {
    if (r.amount !== null) moved += r.amount
    else {
      if (current - r.balance! !== moved) wrong++
      current = r.balance!
      moved = 0
    }
  }
  if (wrong === 0) return outside ? { status: 'sem_total' } : { status: 'confere' }
  const total = rows.reduce((s, r) => s + (r.amount ?? 0), 0)
  return { status: 'nao_confere', expectedCents: rows[first]!.balance!, readCents: rows[last]!.balance! + total }
}
