import { z } from 'zod'
import type { CategoryKind } from '../domain'
import { idSchema, monthKeySchema } from './common'

/** Importação de extrato da conta e fatura do cartão. */

export interface CategorySuggestion {
  categoryId: number
  /** aprendida = escolha anterior do usuário; historico = lançamentos dele; lista = lista pronta do app. */
  source: 'aprendida' | 'historico' | 'lista'
  /** Loja que vende de tudo: pedir para conferir. */
  review: boolean
}

export interface CategoryRuleView {
  id: number
  kind: CategoryKind
  /** Nome como apareceu no banco. */
  label: string
  categoryId: number
  categoryName: string
  categoryColor: string
  categoryIcon: string
}

/** O que a linha vira no app. */
export const ROW_TYPES = [
  'receita',
  'despesa',
  'pagar_pendente',
  'transferencia',
  'pagamento_fatura',
  'investimento',
  'compra',
  'estorno'
] as const
export type RowType = (typeof ROW_TYPES)[number]

/**
 * novo              → entra, se o usuário não desmarcar;
 * possivel_repetido → vem desmarcado, mas o usuário pode incluir;
 * demais            → não entram (o motivo aparece em message).
 */
export type RowStatus = 'novo' | 'possivel_repetido' | 'ja_importado' | 'parcela_existente' | 'ignorado' | 'bloqueado'

export interface StatementRow {
  id: string
  date: string
  description: string
  /** Negativo = gasto ou saída; positivo = entrada ou estorno. */
  amountCents: number
  installment: { number: number; count: number } | null
  status: RowStatus
  message: string | null
  /** Tipos que fazem sentido para esta linha. */
  types: RowType[]
  /** Sugestões; null = o usuário precisa escolher. */
  type: RowType | null
  suggestion: CategorySuggestion | null
  pendingId: number | null
  invoiceId: number | null
  /** Linhas da mesma loja têm a mesma chave: trocar a categoria de uma aplica nas outras. */
  merchantKey: string
}

export interface StatementAnalysis {
  /** Token de uso único que autoriza a importação desta análise. */
  token: string
  fileName: string
  label: string
  target: 'conta' | 'cartao'
  accountId: number | null
  cardId: number | null
  periodStart: string
  periodEnd: string
  invoiceMonth: string | null
  /** A fatura ainda não fechou: pode ganhar compras depois. */
  invoiceOpen: boolean
  rows: StatementRow[]
  /** Total impresso na fatura; null se o arquivo não trouxer. */
  totalCents: number | null
  /** Fatura: compras menos estornos lidos. Extrato: entradas menos saídas. */
  linesCents: number
  /** Extrato: saldo final do banco e o saldo do app na mesma data, sem as linhas novas. */
  closingBalance: { date: string; bankCents: number; appCents: number } | null
  /** Linhas importadas antes para esta fatura que sumiram ou mudaram no arquivo novo. */
  missing: Array<{ date: string; description: string; amountCents: number }>
}

export const statementTargetSchema = z
  .object({
    accountId: idSchema.nullish().transform((v) => v ?? null),
    cardId: idSchema.nullish().transform((v) => v ?? null),
    invoiceMonth: monthKeySchema.nullish().transform((v) => v ?? null)
  })
  .strict()
export type StatementTarget = z.input<typeof statementTargetSchema>

const optionalId = idSchema.nullish().transform((v) => v ?? null)

/** A interface devolve só escolhas: data, valor e descrição vêm sempre da análise guardada. */
export const statementImportSchema = z
  .object({
    token: z.string().uuid(),
    rows: z
      .array(
        z
          .object({
            id: z.string().min(1).max(40),
            type: z.enum(ROW_TYPES),
            categoryId: optionalId,
            /** Transferência: a outra conta. */
            otherAccountId: optionalId,
            /** Pagamento de fatura: qual fatura. */
            invoiceId: optionalId,
            investmentId: optionalId,
            /** Lançamento pendente a marcar como pago. */
            pendingId: optionalId
          })
          .strict()
      )
      .min(1, { message: 'Marque pelo menos uma linha para importar.' })
      .max(20_000)
  })
  .strict()
export type StatementImportInput = z.input<typeof statementImportSchema>
export type StatementRowChoice = z.output<typeof statementImportSchema>['rows'][number]

export interface StatementImportResult {
  batchId: number
  created: number
}

export interface ImportBatchView {
  id: number
  fileName: string
  /** Conta ou cartão. */
  targetName: string
  target: 'conta' | 'cartao'
  invoiceMonth: string | null
  createdAt: string
  itemCount: number
}
