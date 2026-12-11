import { z } from 'zod'
import { idSchema, isoDateSchema, optionalText, positiveCentsSchema, requiredText } from './common'

export const INVESTMENT_TYPES = [
  'reserva_emergencia',
  'poupanca',
  'cdb',
  'tesouro_direto',
  'lci_lca',
  'fundos',
  'acoes',
  'etfs',
  'fiis',
  'criptomoedas',
  'outros'
] as const
export type InvestmentType = (typeof INVESTMENT_TYPES)[number]

export const INVESTMENT_TYPE_LABELS: Record<InvestmentType, string> = {
  reserva_emergencia: 'Reserva de emergência',
  poupanca: 'Poupança',
  cdb: 'CDB',
  tesouro_direto: 'Tesouro Direto',
  lci_lca: 'LCI/LCA',
  fundos: 'Fundos',
  acoes: 'Ações',
  etfs: 'ETFs',
  fiis: 'Fundos imobiliários (FIIs)',
  criptomoedas: 'Criptomoedas',
  outros: 'Outros'
}

const nullableId = idSchema.nullish().transform((v) => v ?? null)

export const investmentInputSchema = z
  .object({
    name: requiredText(80, 'o nome do investimento'),
    institution: optionalText(80),
    type: z.enum(INVESTMENT_TYPES, { error: 'Selecione o tipo de investimento.' }),
    applicationDate: isoDateSchema,
    notes: optionalText(500)
  })
  .strict()
export type InvestmentInput = z.input<typeof investmentInputSchema>

/** Cadastro com aplicação inicial opcional (conta nula = valor que já estava investido antes do app). */
export const investmentCreateSchema = investmentInputSchema
  .extend({
    initialAmountCents: z.number().int().min(0).default(0),
    initialAccountId: nullableId
  })
  .strict()
export type InvestmentCreateInput = z.input<typeof investmentCreateSchema>

export const investmentUpdateSchema = z.object({ id: idSchema, data: investmentInputSchema }).strict()
export const investmentArchiveSchema = z.object({ id: idSchema, archived: z.boolean() }).strict()
export const investmentIdSchema = z.object({ investmentId: idSchema }).strict()

export const investmentTxSchema = z
  .object({
    investmentId: idSchema,
    kind: z.enum(['aplicacao', 'resgate']),
    /** Nula: aporte anterior ao app ou resgate que não entra em nenhuma conta controlada. */
    accountId: nullableId,
    amountCents: positiveCentsSchema,
    date: isoDateSchema,
    notes: optionalText(300)
  })
  .strict()
export type InvestmentTxInput = z.input<typeof investmentTxSchema>

export const valuationSchema = z
  .object({
    investmentId: idSchema,
    date: isoDateSchema,
    valueCents: z.number({ error: 'Informe o valor atual.' }).int().min(0)
  })
  .strict()
export type ValuationInput = z.input<typeof valuationSchema>

export interface InvestmentView {
  id: number
  name: string
  institution: string | null
  type: InvestmentType
  applicationDate: string
  notes: string | null
  archived: boolean
  /** Soma das aplicações. */
  appliedCents: number
  /** Soma dos resgates. */
  redeemedCents: number
  /** Aplicado − resgatado. */
  netInvestedCents: number
  /** Última avaliação + aplicações − resgates posteriores a ela (ou o líquido investido, sem avaliação). */
  currentValueCents: number
  /** Ganho total: valor atual + resgatado − aplicado. */
  profitCents: number
  /** Ganho sobre o total aplicado, em centésimos de ponto percentual (1234 = 12,34%). */
  profitBp: number | null
  lastValuationDate: string | null
}

export interface InvestmentTxView {
  id: number
  kind: 'aplicacao' | 'resgate'
  accountId: number | null
  accountName: string | null
  amountCents: number
  date: string
  notes: string | null
}

export interface ValuationView {
  id: number
  date: string
  valueCents: number
}

export interface InvestmentDetail {
  investment: InvestmentView
  transactions: InvestmentTxView[]
  valuations: ValuationView[]
}

export interface InvestmentsSummary {
  appliedCents: number
  netInvestedCents: number
  currentValueCents: number
  profitCents: number
  profitBp: number | null
  byType: Array<{ type: InvestmentType; currentValueCents: number; percent: number }>
}

export interface Patrimony {
  /** Bancos + dinheiro físico. */
  cashCents: number
  benefitCents: number
  investmentsCents: number
  debtsCents: number
  cardsCents: number
  assetsCents: number
  liabilitiesCents: number
  /** Ativos − passivos. */
  netWorthCents: number
}

export interface PatrimonyPoint {
  month: string
  /** Data de referência (fim do mês ou hoje, no mês corrente). */
  date: string
  assetsCents: number
  liabilitiesCents: number
  netWorthCents: number
  investmentsCents: number
}
