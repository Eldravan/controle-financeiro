/**
 * Nubank: fatura do cartão em OFX (principal) ou CSV.
 *
 * O que se sabe do arquivo:
 *  - OFX: gasto negativo; pagamento e estorno positivos. DTEND é o dia do fechamento.
 *  - Da 2ª parcela em diante, a data é a do começo da fatura, não a da compra.
 *  - Todas as parcelas de uma compra repetem o mesmo identificador (FITID); a compra
 *    e o IOF dela também. O identificador sozinho não diz que a linha é repetida.
 *  - CSV: date,title,amount, com gasto positivo. Não traz período nem total.
 */
import { BANK_ROUNDING_CENTS } from '@shared/cards'
import { DomainError } from '@shared/errors'
import type { StatementDocument } from '../document'
import type { OfxStatement } from '../ofx'
import { isoFrom, parseCents } from '../text'
import type { LineHint, ParsedStatement, StatementCheck, StatementLine, StatementReader } from '../types'

const LABEL = 'Nubank · fatura do cartão'

/** Pagamento ou dívida que veio da fatura anterior: não é compra desta. */
const FROM_PREVIOUS = /^(?:pagamento recebido|saldo (?:em atraso|restante|anterior)|cr[eé]dito de atraso|valor adicionado para pagamento)/i
const CHARGE = /^(?:iof\b|juros\b|multa\b|encargos?\b|anuidade\b|tarifa\b)/i

const isNubank = (st: OfxStatement): boolean => st.target === 'cartao' && /^nu\b|nubank/i.test(st.org ?? '')

export const nubankCartao: StatementReader = {
  id: 'nubank-cartao',
  label: LABEL,

  recognizes(doc) {
    if (doc.kind === 'ofx') return doc.statements.some(isNubank)
    return doc.kind === 'csv' && ['date', 'title', 'amount'].every((c) => doc.table.header.includes(c))
  },

  read(doc) {
    if (doc.kind === 'ofx') return fromOfx(doc.statements.filter(isNubank))
    if (doc.kind === 'csv') return fromCsv(doc)
    throw new DomainError('O app não reconhece este arquivo.')
  }
}

function fromOfx(statements: OfxStatement[]): ParsedStatement {
  if (statements.length !== 1) throw new DomainError('Este arquivo tem mais de uma fatura. Baixe uma fatura por vez.')
  const st = statements[0]!
  const lines = st.transactions.map((t, i) => toLine(`${i + 1}`, t.date, t.memo ?? t.name ?? 'Sem descrição', t.amountCents, t.id))
  return {
    reader: nubankCartao.id,
    label: LABEL,
    target: 'cartao',
    currency: st.currency ?? 'BRL',
    periodStart: st.start,
    periodEnd: st.end,
    invoiceMonth: null,
    closingDate: st.end,
    check: checkTotal(lines, st),
    closingBalance: null,
    lines
  }
}

function fromCsv(doc: Extract<StatementDocument, { kind: 'csv' }>): ParsedStatement {
  const { header, rows } = doc.table
  const [date, title, amount] = ['date', 'title', 'amount'].map((c) => header.indexOf(c)) as [number, number, number]
  const lines = rows.map((r, i) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(r[date]!)
    const iso = m ? isoFrom(m[1]!, m[2]!, m[3]!) : null
    const cents = parseCents(r[amount]!, '.')
    if (iso == null || cents == null) throw new DomainError(`Não deu para ler ${iso == null ? 'a data' : 'o valor'} da linha ${i + 2} do arquivo.`)
    return toLine(`${i + 1}`, iso, r[title]!.trim() || 'Sem descrição', cents === 0 ? 0 : -cents, null)
  })
  return {
    reader: nubankCartao.id,
    label: LABEL,
    target: 'cartao',
    currency: 'BRL',
    periodStart: null,
    periodEnd: null,
    invoiceMonth: null,
    closingDate: null,
    check: { status: 'sem_total' },
    closingBalance: null,
    lines
  }
}

function toLine(id: string, date: string, description: string, amountCents: number, externalId: string | null): StatementLine {
  let hint: LineHint | null = null
  if (FROM_PREVIOUS.test(description)) hint = 'pagamento_recebido'
  else if (amountCents < 0 && CHARGE.test(description)) hint = 'encargo'
  const m = /\s-\sParcela\s(\d{1,2})\/(\d{1,2})$/i.exec(description)
  const [number, count] = m ? [Number(m[1]), Number(m[2])] : [1, 1]
  const installment = count > 1 && number >= 1 && number <= count ? { number, count } : null
  return { id, date, description, title: null, amountCents, externalId, installment, hint }
}

/**
 * Confere com o saldo do arquivo. Conforme os pagamentos feitos antes do
 * fechamento, ele pode ser o total da fatura ou o que faltava pagar: vale
 * qualquer uma das contas. O banco arredonda o total, então 1 centavo é aceito.
 */
function checkTotal(lines: StatementLine[], st: OfxStatement): StatementCheck {
  if (!st.balance) return { status: 'sem_total' }
  const expected = Math.abs(st.balance.cents)
  const sum = (list: StatementLine[]): number => -list.reduce((s, l) => s + l.amountCents, 0)
  const purchases = sum(lines.filter((l) => l.hint !== 'pagamento_recebido'))
  // O que foi pago no primeiro dia costuma ser a fatura anterior.
  const paidDuring = sum(lines.filter((l) => l.hint === 'pagamento_recebido' && l.date !== st.start))
  const difference = Math.min(...[purchases, purchases + paidDuring, sum(lines)].map((v) => Math.abs(Math.abs(v) - expected)))
  if (difference === 0) return { status: 'confere' }
  return difference <= BANK_ROUNDING_CENTS
    ? { status: 'confere', roundingCents: difference }
    : { status: 'nao_confere', expectedCents: expected, readCents: purchases }
}
