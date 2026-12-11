/**
 * Datas são armazenadas como texto ISO "AAAA-MM-DD" (data local, sem fuso)
 * e meses de referência como "AAAA-MM". A exibição é sempre DD/MM/AAAA.
 */

export type IsoDate = string // AAAA-MM-DD
export type MonthKey = string // AAAA-MM

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const MONTH_RE = /^(\d{4})-(\d{2})$/
const BR_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/

export const MONTH_NAMES = [
  'Janeiro',
  'Fevereiro',
  'Março',
  'Abril',
  'Maio',
  'Junho',
  'Julho',
  'Agosto',
  'Setembro',
  'Outubro',
  'Novembro',
  'Dezembro'
] as const

const pad = (n: number, size = 2): string => String(n).padStart(size, '0')

export function daysInMonth(year: number, month: number): number {
  // month: 1–12. Dia 0 do mês seguinte = último dia do mês.
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

export function isValidIsoDate(value: string): boolean {
  const m = ISO_RE.exec(value)
  if (!m) return false
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  return y >= 1900 && y <= 2999 && mo >= 1 && mo <= 12 && d >= 1 && d <= daysInMonth(y, mo)
}

export function isValidMonthKey(value: string): boolean {
  const m = MONTH_RE.exec(value)
  if (!m) return false
  const mo = Number(m[2])
  return Number(m[1]) >= 1900 && mo >= 1 && mo <= 12
}

export function toIsoDate(year: number, month: number, day: number): IsoDate {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`
}

/** "2026-12-11" → "11/12/2026" */
export function formatDateBR(iso: IsoDate): string {
  const m = ISO_RE.exec(iso)
  if (!m) return ''
  return `${m[3]}/${m[2]}/${m[1]}`
}

/** "11/12/2026" → "2026-12-11"; null se inválida (ex.: 30/02/2026). */
export function parseDateBR(input: string): IsoDate | null {
  const m = BR_RE.exec(input.trim())
  if (!m) return null
  const iso = toIsoDate(Number(m[3]), Number(m[2]), Number(m[1]))
  return isValidIsoDate(iso) ? iso : null
}

/** Data de hoje no fuso local. */
export function todayIso(now: Date = new Date()): IsoDate {
  return toIsoDate(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

export function monthKeyOf(iso: IsoDate): MonthKey {
  return iso.slice(0, 7)
}

export function parseMonthKey(key: MonthKey): { year: number; month: number } {
  const m = MONTH_RE.exec(key)
  if (!m) throw new RangeError(`Mês inválido: ${key}`)
  return { year: Number(m[1]), month: Number(m[2]) }
}

export function addMonths(key: MonthKey, delta: number): MonthKey {
  const { year, month } = parseMonthKey(key)
  const index = year * 12 + (month - 1) + delta
  return `${pad(Math.floor(index / 12), 4)}-${pad((index % 12) + 1)}`
}

/** "2026-12" → "Dezembro de 2026" */
export function formatMonthLabel(key: MonthKey): string {
  const { year, month } = parseMonthKey(key)
  return `${MONTH_NAMES[month - 1]} de ${year}`
}

/** Dia ajustado ao tamanho do mês (dia 31 em fevereiro → 28/29). */
export function clampDay(year: number, month: number, day: number): IsoDate {
  return toIsoDate(year, month, Math.min(day, daysInMonth(year, month)))
}

export function addDays(iso: IsoDate, delta: number): IsoDate {
  const m = ISO_RE.exec(iso)
  if (!m) throw new RangeError(`Data inválida: ${iso}`)
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + delta))
  return toIsoDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate())
}

/**
 * Período financeiro de um mês de referência considerando o
 * "primeiro dia do mês" configurado pelo usuário.
 * Ex.: startDay = 5, mês 2026-12 → 05/12/2026 a 04/01/2027.
 * Com startDay = 1 o período é o mês civil.
 */
export function financialPeriod(key: MonthKey, startDay: number): { start: IsoDate; end: IsoDate } {
  if (!Number.isInteger(startDay) || startDay < 1 || startDay > 28) {
    throw new RangeError('O primeiro dia do mês deve estar entre 1 e 28.')
  }
  const { year, month } = parseMonthKey(key)
  const start = toIsoDate(year, month, startDay)
  const next = parseMonthKey(addMonths(key, 1))
  const end = addDays(toIsoDate(next.year, next.month, startDay), -1)
  return { start, end }
}

/** Mês financeiro ao qual uma data pertence, dado o primeiro dia configurado. */
export function financialMonthOf(iso: IsoDate, startDay: number): MonthKey {
  const day = Number(iso.slice(8, 10))
  const key = monthKeyOf(iso)
  return day >= startDay ? key : addMonths(key, -1)
}
