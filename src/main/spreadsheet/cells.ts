/**
 * Conversão das células da planilha (entrada não confiável) para valores do app.
 * Fórmulas nunca são avaliadas: usamos apenas o valor já calculado que o Excel
 * guardou no arquivo. Cada conversão devolve o valor ou uma mensagem em pt-BR.
 */
import {
  ACCOUNT_TYPES,
  ACCOUNT_TYPE_LABELS,
  CATEGORY_ICONS,
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS
} from '@shared/domain'
import { isValidIsoDate, isValidMonthKey, parseDateBR, toIsoDate } from '@shared/date'
import { MAX_AMOUNT_CENTS } from '@shared/schemas/common'
import { INVESTMENT_TYPES, INVESTMENT_TYPE_LABELS } from '@shared/schemas/investments'
import { parseBRL } from '@shared/money'
import {
  CATEGORY_KIND_LABELS,
  DEBT_STATUS_LABELS,
  INVESTMENT_TX_LABELS,
  NATURE_LABELS,
  NO,
  STATUS_LABELS,
  TRANSACTION_KIND_LABELS,
  YES,
  type ColumnDef,
  type ListName
} from './layout'

/** Compara nomes sem diferenciar maiúsculas, acentos e espaços repetidos. */
export function norm(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export type Raw = string | number | boolean | Date | null
export type Converted<T> = { ok: true; value: T } | { ok: false; message: string }

const ok = <T>(value: T): Converted<T> => ({ ok: true, value })
const fail = (message: string): Converted<never> => ({ ok: false, message })

/** Valor "cru" da célula: texto, número, data, booleano ou null. */
export function rawValue(value: unknown): Raw | { error: string } {
  if (value == null) return null
  if (typeof value === 'string') {
    const t = value.trim()
    return t === '' ? null : t
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : { error: 'número inválido' }
  if (typeof value === 'boolean') return value
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? { error: 'data inválida' } : value
  if (typeof value === 'object') {
    const v = value as Record<string, unknown>
    if ('error' in v) return { error: `a célula mostra o erro ${String(v.error)}` }
    if ('formula' in v || 'sharedFormula' in v) {
      // Nunca avaliamos a fórmula: só o resultado que o Excel já calculou.
      if (!('result' in v) || v.result === undefined) return { error: 'a fórmula não tem valor calculado; abra no Excel e salve de novo' }
      return rawValue(v.result)
    }
    if (Array.isArray(v.richText)) {
      return rawValue((v.richText as Array<{ text?: unknown }>).map((r) => String(r.text ?? '')).join(''))
    }
    if ('text' in v) return rawValue(v.text)
  }
  return { error: 'conteúdo não reconhecido' }
}

/* ------------------------------------------------------- listas fixas */

interface Option<T> {
  label: string
  value: T
  aliases?: string[]
}

const fromLabels = <K extends string>(labels: Record<K, string>, extra: Partial<Record<K, string[]>> = {}): Option<string>[] =>
  (Object.keys(labels) as K[]).map((k): Option<string> => ({ label: labels[k], value: k, aliases: [k, ...(extra[k] ?? [])] }))

export const LIST_OPTIONS: { [L in ListName]: Option<string | boolean>[] } = {
  simNao: [
    { label: YES, value: true, aliases: ['s', 'x', 'verdadeiro', 'true', '1'] },
    { label: NO, value: false, aliases: ['n', 'nao', 'falso', 'false', '0'] }
  ],
  tiposConta: ACCOUNT_TYPES.map((t): Option<string> => ({ label: ACCOUNT_TYPE_LABELS[t], value: t, aliases: [t] })).concat([
    { label: 'VA', value: 'vale_alimentacao', aliases: ['va'] },
    { label: 'VR', value: 'vale_refeicao', aliases: ['vr'] },
    { label: 'Corrente', value: 'corrente', aliases: [] },
    { label: 'Poupança', value: 'poupanca', aliases: [] },
    { label: 'Dinheiro', value: 'dinheiro', aliases: [] }
  ]),
  naturezas: fromLabels(NATURE_LABELS, { convencional: ['dinheiro'], beneficio: ['beneficio', 'va/vr'] }),
  tiposCategoria: fromLabels(CATEGORY_KIND_LABELS),
  tiposLancamento: fromLabels(TRANSACTION_KIND_LABELS, {
    credito_beneficio: ['credito', 'credito va', 'credito vr', 'credito de beneficio'],
    ajuste: ['ajuste']
  }),
  status: fromLabels(STATUS_LABELS, { efetivada: ['pago', 'recebido', 'efetivado', 'pago/recebido'], pendente: ['a pagar', 'a receber'] }),
  formasPagamento: PAYMENT_METHODS.map((m): Option<string> => ({ label: PAYMENT_METHOD_LABELS[m], value: m, aliases: [m] })).concat([
    { label: 'Débito', value: 'debito', aliases: [] },
    { label: 'TED', value: 'transferencia', aliases: ['ted', 'doc'] },
    { label: 'VA/VR', value: 'beneficio', aliases: ['va', 'vr'] }
  ]),
  tiposInvestimento: INVESTMENT_TYPES.map((t): Option<string> => ({ label: INVESTMENT_TYPE_LABELS[t], value: t, aliases: [t] })).concat([
    { label: 'FIIs', value: 'fiis', aliases: ['fii'] },
    { label: 'Tesouro', value: 'tesouro_direto', aliases: [] },
    { label: 'Cripto', value: 'criptomoedas', aliases: [] }
  ]),
  movimentosInvestimento: fromLabels(INVESTMENT_TX_LABELS, { aplicacao: ['aporte', 'deposito'], resgate: ['saque', 'retirada'] }),
  situacoesDivida: fromLabels(DEBT_STATUS_LABELS),
  icones: CATEGORY_ICONS.map((i) => ({ label: i, value: i }))
}

const optionIndex = new Map<ListName, Map<string, string | boolean>>()
function indexOf(list: ListName): Map<string, string | boolean> {
  let idx = optionIndex.get(list)
  if (!idx) {
    idx = new Map()
    for (const o of LIST_OPTIONS[list]) {
      for (const k of [o.label, ...(o.aliases ?? [])]) if (!idx.has(norm(k))) idx.set(norm(k), o.value)
    }
    optionIndex.set(list, idx)
  }
  return idx
}

/* ---------------------------------------------------------- conversões */

function textOf(raw: Raw): string | null {
  if (raw == null) return null
  if (typeof raw === 'string') return raw
  if (typeof raw === 'number') return Number.isInteger(raw) ? String(raw) : String(raw).replace('.', ',')
  return null
}

function centsOf(raw: Raw): Converted<number> {
  if (typeof raw === 'number') {
    const c = raw * 100
    const r = Math.round(c)
    if (Math.abs(c - r) > 1e-6 * Math.max(1, Math.abs(c))) return fail('use no máximo 2 casas decimais')
    if (!Number.isSafeInteger(r) || Math.abs(r) > MAX_AMOUNT_CENTS) return fail('valor muito alto')
    return ok(r === 0 ? 0 : r)
  }
  if (typeof raw === 'string') {
    const c = parseBRL(raw)
    if (c == null) return fail(`"${raw}" não é um valor. Use números, ex.: 1.234,56`)
    if (Math.abs(c) > MAX_AMOUNT_CENTS) return fail('valor muito alto')
    return ok(c)
  }
  return fail('esperava um valor em reais, ex.: 1.234,56')
}

/** Número de série do Excel (dias desde 30/12/1899) → data ISO. */
function serialToIso(n: number): string | null {
  if (!Number.isFinite(n) || n < 1 || n > 2_958_465) return null
  const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86_400_000)
  return toIsoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
}

function dateOf(raw: Raw): Converted<string> {
  let iso: string | null = null
  if (raw instanceof Date) {
    // A biblioteca entrega a data do Excel como meia-noite UTC; aceitamos também
    // horários residuais (ex.: 23:59:59.999 por arredondamento).
    const t = new Date(raw.getTime() + 1000)
    iso = toIsoDate(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate())
  } else if (typeof raw === 'number') {
    iso = serialToIso(raw)
  } else if (typeof raw === 'string') {
    iso = parseDateBR(raw) ?? (/^\d{4}-\d{2}-\d{2}$/.test(raw) && isValidIsoDate(raw) ? raw : null)
  }
  if (!iso || !isValidIsoDate(iso) || iso < '1990-01-01' || iso > '2100-12-31') {
    return fail(raw == null ? 'informe a data' : `"${describe(raw)}" não é uma data válida. Use DD/MM/AAAA`)
  }
  return ok(iso)
}

function monthOf(raw: Raw): Converted<string> {
  if (typeof raw === 'string') {
    const m = /^(\d{1,2})\/(\d{4})$/.exec(raw.trim())
    if (m) {
      const key = `${m[2]}-${m[1]!.padStart(2, '0')}`
      return isValidMonthKey(key) ? ok(key) : fail(`"${raw}" não é um mês válido. Use MM/AAAA`)
    }
  }
  const d = dateOf(raw)
  if (!d.ok) return fail(raw == null ? 'informe o mês' : `"${describe(raw)}" não é um mês válido. Use MM/AAAA`)
  return ok(d.value.slice(0, 7))
}

function intOf(raw: Raw, col: ColumnDef): Converted<number> {
  let n: number | null = null
  if (typeof raw === 'number') n = raw
  else if (typeof raw === 'string' && /^-?\d+$/.test(raw.replace(/\./g, ''))) n = Number(raw.replace(/\./g, ''))
  if (n == null || !Number.isFinite(n) || Math.abs(n - Math.round(n)) > 1e-9) return fail(`"${describe(raw)}" não é um número inteiro`)
  n = Math.round(n)
  const min = col.min ?? 0
  const max = col.max ?? 1_000_000
  if (n < min || n > max) return fail(`use um número de ${min} a ${max}`)
  return ok(n)
}

function percentOf(raw: Raw, col: ColumnDef): Converted<number> {
  let n: number | null = null
  if (typeof raw === 'number') n = raw
  else if (typeof raw === 'string') {
    const s = raw.replace('%', '').trim().replace(/\./g, '').replace(',', '.')
    if (/^\d+(\.\d+)?$/.test(s)) n = Number(s)
  }
  if (n == null) return fail(`"${describe(raw)}" não é um percentual. Ex.: 1,99`)
  const bp = Math.round(n * 100)
  if (Math.abs(n * 100 - bp) > 1e-6) return fail('use no máximo 2 casas decimais')
  if (n < (col.min ?? 0) || n > (col.max ?? 1000)) return fail(`use um percentual de ${col.min ?? 0} a ${col.max ?? 1000}`)
  return ok(bp)
}

function describe(raw: Raw): string {
  if (raw instanceof Date) return raw.toISOString().slice(0, 10)
  return String(raw)
}

/**
 * Converte uma célula conforme a coluna. Para listas fixas devolve o valor
 * interno (ex.: "Conta digital" → "digital"; "Sim" → true).
 */
export function convert(col: ColumnDef, raw: Raw): Converted<unknown> {
  if (raw == null) return ok(null)
  if (col.list && 'fixed' in col.list) {
    const text = textOf(raw) ?? (typeof raw === 'boolean' ? (raw ? YES : NO) : null)
    const value = text == null ? undefined : indexOf(col.list.fixed).get(norm(text))
    if (value === undefined) {
      const options = LIST_OPTIONS[col.list.fixed].slice(0, 12).map((o) => o.label)
      return fail(`"${describe(raw)}" não é uma opção válida. Escolha da lista${options.length ? ` (ex.: ${options.slice(0, 4).join(', ')})` : ''}`)
    }
    return ok(value)
  }
  switch (col.type) {
    case 'text': {
      const t = textOf(raw)
      if (t == null) return fail('esperava um texto')
      if (col.maxLength && t.length > col.maxLength) return fail(`use no máximo ${col.maxLength} caracteres`)
      return ok(t)
    }
    case 'money': {
      const c = centsOf(raw)
      if (c.ok && c.value < 0) return fail('o valor não pode ser negativo')
      return c
    }
    case 'signedMoney':
      return centsOf(raw)
    case 'date':
      return dateOf(raw)
    case 'month':
      return monthOf(raw)
    case 'int':
      return intOf(raw, col)
    case 'percent':
      return percentOf(raw, col)
  }
}
