import { z } from 'zod'
import { colorSchema, idSchema, isoDateSchema, monthKeySchema, optionalText, positiveCentsSchema, requiredText } from './common'

/* ------------------------------------------------------------------ Cartões */

export const cardInputSchema = z
  .object({
    name: requiredText(60, 'o nome do cartão'),
    institution: optionalText(80),
    limitCents: z.number({ error: 'Informe o limite.' }).int().min(0, { message: 'O limite não pode ser negativo.' }),
    closingDay: z.number({ error: 'Informe o dia de fechamento.' }).int().min(1).max(31),
    dueDay: z.number({ error: 'Informe o dia de vencimento.' }).int().min(1).max(31),
    color: colorSchema,
    notes: optionalText(500)
  })
  .strict()
export type CardInput = z.input<typeof cardInputSchema>
export const cardUpdateSchema = z.object({ id: idSchema, data: cardInputSchema }).strict()
export const cardArchiveSchema = z.object({ id: idSchema, archived: z.boolean() }).strict()

export type InvoiceStatus = 'aberta' | 'fechada' | 'paga'

export interface InvoiceView {
  id: number
  cardId: number
  referenceMonth: string
  closingDate: string
  dueDate: string
  /** Valor a pagar: compras − estornos − crédito da fatura anterior. */
  totalCents: number
  /** Soma das parcelas, antes dos estornos. */
  purchasesCents: number
  creditsCents: number
  /** Crédito que sobrou da fatura anterior e abateu desta. */
  carriedCents: number
  paidCents: number
  remainingCents: number
  status: InvoiceStatus
  /** Fechada, não paga e com vencimento já passado. */
  overdue: boolean
  installmentCount: number
}

export interface CardView {
  id: number
  name: string
  institution: string | null
  limitCents: number
  closingDay: number
  dueDay: number
  color: string
  notes: string | null
  archived: boolean
  /** Limite comprometido: tudo o que ainda não foi pago (inclui parcelas futuras). */
  committedCents: number
  availableCents: number
  /** Fatura que recebe compras feitas hoje. */
  currentInvoiceMonth: string
  currentInvoiceCents: number
  /** Soma das faturas fechadas ainda não pagas. */
  closedUnpaidCents: number
  purchaseCount: number
}

/* ------------------------------------------------------------------ Compras */

export const purchaseInputSchema = z
  .object({
    cardId: idSchema,
    description: requiredText(120, 'a descrição'),
    totalCents: positiveCentsSchema,
    categoryId: idSchema,
    purchaseDate: isoDateSchema,
    installmentCount: z
      .number({ error: 'Informe a quantidade de parcelas.' })
      .int()
      .min(1, { message: 'Mínimo de 1 parcela.' })
      .max(72, { message: 'Máximo de 72 parcelas.' }),
    /**
     * Mês da fatura da 1ª parcela lançada. Se omitido, é calculado pela data da compra
     * (ou, com parcelas já pagas, é a próxima fatura em aberto a partir de hoje).
     */
    firstInvoiceMonth: monthKeySchema.nullish().transform((v) => v ?? null),
    /** Parcelas pagas antes de usar o app: não geram fatura, despesa nem limite usado. */
    paidInstallmentsBefore: z
      .number({ error: 'Informe quantas parcelas já foram pagas.' })
      .int({ message: 'Use um número inteiro de parcelas.' })
      .min(0, { message: 'Não pode ser negativo.' })
      .max(71, { message: 'Máximo de 71 parcelas já pagas.' })
      .default(0),
    /** Valor da 1ª parcela, quando ela é diferente das outras. */
    firstInstallmentCents: positiveCentsSchema.nullish().transform((v) => v ?? null),
    notes: optionalText(500)
  })
  .strict()
  .refine(
    (d) =>
      d.firstInstallmentCents == null ||
      (d.installmentCount > 1 &&
        d.paidInstallmentsBefore === 0 &&
        d.totalCents - d.firstInstallmentCents >= d.installmentCount - 1 &&
        (d.totalCents - d.firstInstallmentCents) % (d.installmentCount - 1) === 0),
    { message: 'Tirando a 1ª parcela, as outras precisam ter todas o mesmo valor.', path: ['firstInstallmentCents'] }
  )
  .refine((d) => d.paidInstallmentsBefore < d.installmentCount, {
    message: 'As parcelas já pagas devem ser menos que o total de parcelas.',
    path: ['paidInstallmentsBefore']
  })
export type PurchaseInput = z.input<typeof purchaseInputSchema>
export const purchaseUpdateSchema = z.object({ id: idSchema, data: purchaseInputSchema }).strict()

export interface PurchaseView {
  id: number
  cardId: number
  description: string
  totalCents: number
  categoryId: number
  categoryName: string
  categoryColor: string
  categoryIcon: string
  purchaseDate: string
  installmentCount: number
  firstInvoiceMonth: string
  /** Parcelas pagas antes de usar o app (não existem em fatura). */
  paidInstallmentsBefore: number
  notes: string | null
  /** Parcelas em faturas ainda não quitadas. */
  remainingInstallments: number
  remainingCents: number
  /** Alguma fatura da compra já recebeu pagamento (só descrição/categoria podem mudar). */
  locked: boolean
}

export interface InvoiceItem {
  installmentId: number
  purchaseId: number
  description: string
  purchaseDate: string
  number: number
  count: number
  amountCents: number
  categoryName: string
  categoryColor: string
  categoryIcon: string
}

export interface InvoicePaymentView {
  id: number
  accountId: number
  accountName: string
  amountCents: number
  date: string
}

/** Estorno ou desconto lançado na fatura. */
export interface InvoiceCreditView {
  id: number
  description: string
  amountCents: number
  date: string
  notes: string | null
  categoryId: number
  categoryName: string
  categoryColor: string
  categoryIcon: string
}

export const invoiceCreditSchema = z
  .object({
    cardId: idSchema,
    description: requiredText(120, 'a descrição'),
    amountCents: positiveCentsSchema,
    categoryId: idSchema,
    date: isoDateSchema,
    /** Fatura em que o estorno aparece. Se omitido, é calculada pela data. */
    invoiceMonth: monthKeySchema.nullish().transform((v) => v ?? null),
    notes: optionalText(500)
  })
  .strict()
export type InvoiceCreditInput = z.input<typeof invoiceCreditSchema>

export interface InvoiceDetail {
  invoice: InvoiceView
  items: InvoiceItem[]
  credits: InvoiceCreditView[]
  payments: InvoicePaymentView[]
}

export const cardIdSchema = z.object({ cardId: idSchema }).strict()
export const invoiceIdSchema = z.object({ invoiceId: idSchema }).strict()

export const invoicePaymentSchema = z
  .object({
    invoiceId: idSchema,
    accountId: idSchema,
    amountCents: positiveCentsSchema,
    date: isoDateSchema
  })
  .strict()
export type InvoicePaymentInput = z.input<typeof invoicePaymentSchema>
