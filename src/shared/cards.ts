/**
 * Regras de calendário de cartão de crédito.
 *
 * A fatura é identificada pelo mês do VENCIMENTO (mês de referência).
 *  - Se o dia de vencimento é maior que o de fechamento (fecha 3, vence 10),
 *    fechamento e vencimento ficam no mesmo mês.
 *  - Caso contrário (fecha 25, vence 5), o fechamento é no mês anterior ao vencimento.
 * Compras feitas NO dia do fechamento ou depois entram na fatura seguinte.
 */
import { addMonths, clampDay, monthKeyOf, parseMonthKey, type IsoDate, type MonthKey } from './date'
import { splitInstallments } from './money'

/**
 * O banco arredonda o total da fatura por conta própria: ele pode cobrar 1 centavo
 * a mais ou a menos do que a soma das compras. Mais que isso é erro de verdade.
 */
export const BANK_ROUNDING_CENTS = 1

export function invoiceDates(reference: MonthKey, closingDay: number, dueDay: number): { closingDate: IsoDate; dueDate: IsoDate } {
  const { year, month } = parseMonthKey(reference)
  const dueDate = clampDay(year, month, dueDay)
  const closingMonth = parseMonthKey(dueDay > closingDay ? reference : addMonths(reference, -1))
  const closingDate = clampDay(closingMonth.year, closingMonth.month, closingDay)
  return { closingDate, dueDate }
}

/** Fatura (mês de referência) em que entra uma compra feita na data informada. */
export function invoiceMonthForPurchase(date: IsoDate, closingDay: number, dueDay: number): MonthKey {
  const start = addMonths(monthKeyOf(date), -1)
  for (let i = 0; i < 4; i++) {
    const m = addMonths(start, i)
    if (invoiceDates(m, closingDay, dueDay).closingDate > date) return m
  }
  /* c8 ignore next */
  return addMonths(start, 4)
}

/**
 * Plano de parcelas: valor e fatura de cada uma.
 * O valor é dividido sobre o total e o total de parcelas (os centavos de sobra
 * ficam nas primeiras). Com parcelas já pagas antes do app, elas são puladas:
 * só as restantes entram, com a numeração original, a partir de firstInvoiceMonth.
 * Alguns bancos põem toda a sobra na 1ª parcela: firstCents informa o valor dela.
 */
export function installmentPlan(
  totalCents: number,
  count: number,
  firstInvoiceMonth: MonthKey,
  paidBefore = 0,
  firstCents: number | null = null
): Array<{ number: number; amountCents: number; invoiceMonth: MonthKey }> {
  const amounts = firstCents == null ? splitInstallments(totalCents, count) : [firstCents, ...splitInstallments(totalCents - firstCents, count - 1)]
  return amounts
    .map((amountCents, i) => ({ number: i + 1, amountCents, invoiceMonth: addMonths(firstInvoiceMonth, i - paidBefore) }))
    .slice(paidBefore)
}
