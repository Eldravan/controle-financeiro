import { z } from 'zod'
import { idSchema, isoDateSchema, optionalText, positiveCentsSchema, requiredText } from './common'

export const DEBT_STATUSES = ['ativa', 'renegociada', 'quitada'] as const
export type DebtStatus = (typeof DEBT_STATUSES)[number]

const nullableInt = (min: number, max = Number.MAX_SAFE_INTEGER) =>
  z
    .number()
    .int()
    .min(min)
    .max(max)
    .nullish()
    .transform((v) => v ?? null)

export const debtInputSchema = z
  .object({
    name: requiredText(80, 'o nome da dívida'),
    creditor: optionalText(80),
    originalAmountCents: positiveCentsSchema,
    /** Saldo devedor na data informada (pode incluir juros). */
    balanceCents: z.number({ error: 'Informe o valor atual devido.' }).int().min(0),
    balanceDate: isoDateSchema,
    /** Juros mensais em centésimos de ponto percentual (199 = 1,99% a.m.). */
    monthlyInterestBp: nullableInt(0, 100_000),
    contractDate: isoDateSchema,
    dueDate: isoDateSchema.nullish().transform((v) => v ?? null),
    installmentCount: nullableInt(1, 600),
    installmentCents: nullableInt(1),
    paidInstallmentsBefore: z.number().int().min(0).default(0),
    status: z.enum(['ativa', 'renegociada']).default('ativa'),
    notes: optionalText(500)
  })
  .strict()
export type DebtInput = z.input<typeof debtInputSchema>
export const debtUpdateSchema = z.object({ id: idSchema, data: debtInputSchema }).strict()

export const debtBalanceSchema = z
  .object({ id: idSchema, balanceCents: z.number().int().min(0), date: isoDateSchema })
  .strict()

export const debtPaymentSchema = z
  .object({
    debtId: idSchema,
    accountId: idSchema.nullish().transform((v) => v ?? null),
    amountCents: positiveCentsSchema,
    /** Parte que reduz o saldo devedor; o restante é juros/encargos. Padrão: valor inteiro. */
    principalCents: z.number().int().min(0).nullish().transform((v) => v ?? null),
    date: isoDateSchema,
    notes: optionalText(300)
  })
  .strict()
export type DebtPaymentInput = z.input<typeof debtPaymentSchema>

export const debtIdSchema = z.object({ debtId: idSchema }).strict()

export interface DebtView {
  id: number
  name: string
  creditor: string | null
  originalAmountCents: number
  balanceCents: number
  balanceDate: string
  monthlyInterestBp: number | null
  contractDate: string
  dueDate: string | null
  installmentCount: number | null
  installmentCents: number | null
  paidInstallmentsBefore: number
  notes: string | null
  /** Situação exibida: "quitada" quando o saldo devedor chega a zero. */
  status: DebtStatus
  storedStatus: 'ativa' | 'renegociada'
  /** Valor ainda devido hoje. */
  currentBalanceCents: number
  /** Total já pago pelo app (inclui juros). */
  totalPaidCents: number
  interestPaidCents: number
  paidInstallments: number
  remainingInstallments: number | null
  paymentCount: number
}

export interface DebtPaymentView {
  id: number
  debtId: number
  accountId: number | null
  accountName: string | null
  amountCents: number
  principalCents: number
  installmentNumber: number | null
  date: string
  notes: string | null
}

export interface DebtsSummary {
  /** Soma dos saldos devedores (dívidas não quitadas). */
  totalDebtCents: number
  totalPaidCents: number
  /** Parcelas mensais das dívidas em aberto. */
  monthlyCommitmentCents: number
  /** Cartões: tudo o que ainda não foi pago (faturas fechadas, atuais e parcelas futuras). */
  cardsOpenCents: number
  /** Dívidas + cartões. */
  totalObligationsCents: number
}
