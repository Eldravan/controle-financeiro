import { z } from 'zod'
import {
  ACCOUNT_NATURES,
  ACCOUNT_TYPES,
  CATEGORY_ICONS,
  CATEGORY_KINDS,
  PAYMENT_METHODS,
  TRANSACTION_STATUSES,
  type AccountGroup,
  type AccountNature,
  type AccountType,
  type CategoryKind,
  type PaymentMethod,
  type TransactionKind,
  type TransactionStatus
} from '../domain'
import {
  centsSchema,
  colorSchema,
  idSchema,
  isoDateSchema,
  optionalText,
  positiveCentsSchema,
  requiredText
} from './common'

/* ------------------------------------------------------------------ Contas */

export const accountInputSchema = z
  .object({
    name: requiredText(80, 'o nome da conta'),
    institution: optionalText(80),
    type: z.enum(ACCOUNT_TYPES, { error: 'Selecione o tipo de conta.' }),
    /** Usado apenas quando type = "outra". */
    nature: z.enum(ACCOUNT_NATURES).optional(),
    initialBalanceCents: centsSchema,
    initialBalanceDate: isoDateSchema,
    color: colorSchema,
    notes: optionalText(500),
    monthlyCreditCents: z.number().int().min(0).nullish().transform((v) => v ?? null),
    creditDay: z.number().int().min(1).max(31).nullish().transform((v) => v ?? null)
  })
  .strict()
export type AccountInput = z.input<typeof accountInputSchema>

export const accountUpdateSchema = z.object({ id: idSchema, data: accountInputSchema }).strict()
export const accountArchiveSchema = z.object({ id: idSchema, archived: z.boolean() }).strict()
export const accountAdjustSchema = z
  .object({
    id: idSchema,
    targetBalanceCents: centsSchema,
    date: isoDateSchema,
    description: optionalText(120)
  })
  .strict()
export type AccountAdjustInput = z.input<typeof accountAdjustSchema>

export interface AccountView {
  id: number
  name: string
  institution: string | null
  type: AccountType
  nature: AccountNature
  group: AccountGroup
  initialBalanceCents: number
  initialBalanceDate: string
  color: string
  notes: string | null
  monthlyCreditCents: number | null
  creditDay: number | null
  archived: boolean
  balanceCents: number
  movementCount: number
}

export interface AccountsSummary {
  /** Bancos + dinheiro físico (dinheiro convencional disponível). */
  availableCents: number
  bankCents: number
  cashCents: number
  benefitCents: number
  /** Distribuição percentual entre os grupos (sobre o total de saldos positivos). */
  distribution: Array<{ group: AccountGroup; cents: number; percent: number }>
}

/* -------------------------------------------------------------- Categorias */

export const categoryInputSchema = z
  .object({
    name: requiredText(50, 'o nome da categoria'),
    kind: z.enum(CATEGORY_KINDS),
    color: colorSchema,
    icon: z.enum(CATEGORY_ICONS, { error: 'Ícone inválido.' }),
    food: z.boolean().default(false)
  })
  .strict()
export type CategoryInput = z.input<typeof categoryInputSchema>
export const categoryUpdateSchema = z.object({ id: idSchema, data: categoryInputSchema }).strict()

export interface CategoryView {
  id: number
  name: string
  kind: CategoryKind
  color: string
  icon: string
  food: boolean
  isDefault: boolean
  usageCount: number
}

export const periodSchema = z.object({ start: isoDateSchema, end: isoDateSchema }).strict()
export type Period = z.infer<typeof periodSchema>

export interface CategorySpending {
  categoryId: number
  /** Gasto com dinheiro convencional. */
  conventionalCents: number
  /** Parcelas de cartão com vencimento no período. */
  cardCents: number
  /** Gasto pago com benefícios (VA/VR). */
  benefitCents: number
  totalCents: number
}

/* ------------------------------------------------------------ Lançamentos */

export const transactionInputSchema = z
  .object({
    kind: z.enum(['receita', 'despesa']),
    description: requiredText(120, 'a descrição'),
    amountCents: positiveCentsSchema,
    categoryId: idSchema,
    accountId: idSchema.nullish().transform((v) => v ?? null),
    date: isoDateSchema,
    dueDate: isoDateSchema.nullish().transform((v) => v ?? null),
    paymentMethod: z.enum(PAYMENT_METHODS).nullish().transform((v) => v ?? null),
    status: z.enum(TRANSACTION_STATUSES),
    merchant: optionalText(80),
    notes: optionalText(500)
  })
  .strict()
export type TransactionInput = z.input<typeof transactionInputSchema>
export const transactionUpdateSchema = z.object({ id: idSchema, data: transactionInputSchema }).strict()

export const settleSchema = z.object({ id: idSchema, accountId: idSchema, date: isoDateSchema }).strict()

export const benefitCreditSchema = z
  .object({
    accountId: idSchema,
    amountCents: positiveCentsSchema,
    date: isoDateSchema,
    description: optionalText(120)
  })
  .strict()
export type BenefitCreditInput = z.input<typeof benefitCreditSchema>

export const benefitCreditUpdateSchema = z.object({ id: idSchema, data: benefitCreditSchema }).strict()

/* --------------------------------------------------------- Transferências */

export const transferInputSchema = z
  .object({
    fromAccountId: idSchema,
    toAccountId: idSchema,
    amountCents: positiveCentsSchema,
    date: isoDateSchema,
    description: optionalText(120)
  })
  .strict()
export type TransferInput = z.input<typeof transferInputSchema>
export const transferUpdateSchema = z.object({ id: idSchema, data: transferInputSchema }).strict()

/* -------------------------------------------- Histórico unificado (filtros) */

export const MOVEMENT_TYPES = [
  'receita',
  'despesa',
  'cartao',
  'transferencia',
  'pagamento_fatura',
  'pagamento_divida',
  'investimento',
  'credito_beneficio',
  'ajuste'
] as const
export type MovementType = (typeof MOVEMENT_TYPES)[number]

export const movementFilterSchema = z
  .object({
    start: isoDateSchema.optional(),
    end: isoDateSchema.optional(),
    types: z.array(z.enum(MOVEMENT_TYPES)).optional(),
    status: z.enum(TRANSACTION_STATUSES).optional(),
    categoryId: idSchema.optional(),
    accountId: idSchema.optional(),
    cardId: idSchema.optional(),
    search: z.string().trim().max(100).optional()
  })
  .strict()
export type MovementFilter = z.input<typeof movementFilterSchema>

interface CardRef {
  id: number
  name: string
  color: string
}

interface AccountRef {
  id: number
  name: string
  color: string
  nature: AccountNature
}

export type MovementRow =
  | {
      source: 'transacao'
      id: number
      kind: TransactionKind
      description: string
      amountCents: number
      date: string
      dueDate: string | null
      status: TransactionStatus
      paymentMethod: PaymentMethod | null
      merchant: string | null
      notes: string | null
      category: { id: number; name: string; color: string; icon: string } | null
      account: AccountRef | null
    }
  | {
      source: 'transferencia'
      id: number
      kind: 'transferencia'
      description: string | null
      amountCents: number
      date: string
      fromAccount: AccountRef
      toAccount: AccountRef
    }
  | {
      /** Parcela de compra no cartão, datada pelo vencimento da fatura em que é cobrada. */
      source: 'cartao'
      id: number
      purchaseId: number
      kind: 'cartao'
      description: string
      amountCents: number
      date: string
      purchaseDate: string
      installmentNumber: number
      installmentCount: number
      /** Parcelas da compra pagas antes de usar o app (não aparecem no histórico). */
      paidInstallmentsBefore: number
      invoiceMonth: string
      category: { id: number; name: string; color: string; icon: string }
      card: CardRef
    }
  | {
      /** Estorno na fatura do cartão, datado pelo vencimento dela. Diminui a despesa. */
      source: 'estorno_cartao'
      id: number
      kind: 'estorno_cartao'
      description: string
      amountCents: number
      date: string
      creditDate: string
      invoiceMonth: string
      notes: string | null
      category: { id: number; name: string; color: string; icon: string }
      card: CardRef
    }
  | {
      source: 'pagamento_fatura'
      id: number
      kind: 'pagamento_fatura'
      amountCents: number
      date: string
      invoiceId: number
      invoiceMonth: string
      account: AccountRef
      card: CardRef
    }
  | {
      source: 'pagamento_divida'
      id: number
      kind: 'pagamento_divida'
      amountCents: number
      principalCents: number
      installmentNumber: number | null
      date: string
      notes: string | null
      account: AccountRef | null
      debt: { id: number; name: string }
    }
  | {
      /** Aplicação (sai da conta) ou resgate (volta para a conta). Não é receita nem despesa. */
      source: 'investimento'
      id: number
      kind: 'investimento'
      direction: 'aplicacao' | 'resgate'
      amountCents: number
      date: string
      notes: string | null
      account: AccountRef | null
      investment: { id: number; name: string }
    }

export interface MovementSummary {
  /** Receitas efetivadas (não inclui créditos de benefício nem transferências). */
  incomeCents: number
  /** Despesas do período: pagas com dinheiro convencional + parcelas de cartão. */
  expenseCents: number
  /** Despesas pagas com dinheiro convencional (conta ou espécie). */
  cashExpenseCents: number
  /** Parcelas de cartão cobradas em faturas com vencimento no período. */
  cardExpenseCents: number
  /** Pagamentos de dívidas (não entram nas despesas, mas reduzem o saldo do período). */
  debtPaymentCents: number
  /** Aplicações com dinheiro das contas no período (não são despesa). */
  investedCents: number
  /** Resgates para as contas no período (não são receita). */
  redeemedCents: number
  /** Consumo pago com benefícios (VA/VR). */
  benefitExpenseCents: number
  /** incomeCents − expenseCents − debtPaymentCents. */
  balanceCents: number
  pendingIncomeCents: number
  pendingExpenseCents: number
  pendingCount: number
}

/* ------------------------------------------------------------- Benefícios */

export interface BenefitStatus {
  accountId: number
  /** Crédito do mês corrente já registrado? */
  creditedThisMonth: boolean
  /** O dia do crédito já chegou e o crédito não foi lançado. */
  creditDue: boolean
  monthConsumptionCents: number
  monthCreditCents: number
}
