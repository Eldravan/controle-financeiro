import { z } from 'zod'
import type { CategoryKind } from '../domain'
import { centsSchema, idSchema, monthKeySchema } from './common'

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
  'estorno',
  /** A compra parcelada já está no app; só o valor das parcelas muda. */
  'ajustar_parcela'
] as const
export type RowType = (typeof ROW_TYPES)[number]

/**
 * novo              → entra, se o usuário não desmarcar;
 * possivel_repetido → vem desmarcado, mas o usuário pode incluir;
 * demais            → não entram (o motivo aparece em message).
 */
export type RowStatus = 'novo' | 'possivel_repetido' | 'ja_importado' | 'parcela_existente' | 'ignorado' | 'bloqueado'

/** Conferência do que foi lido com o que está impresso no arquivo. */
export type StatementCheck =
  | {
      status: 'confere'
      /** Centavo que o banco arredondou, se houver. */
      roundingCents?: number
    }
  /** O arquivo não traz o total: o usuário digita. */
  | { status: 'sem_total' }
  | { status: 'nao_confere'; expectedCents: number; readCents: number }

export interface StatementRow {
  id: string
  date: string
  /** Nome da loja ou da pessoa. */
  description: string
  /** Texto completo do banco. */
  bankText: string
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
  /** Compra parcelada cujas parcelas serão corrigidas. */
  purchaseId: number | null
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
  /** O arquivo não diz o mês: o app calculou pelo fechamento, e o usuário confirma. */
  invoiceMonthGuessed: boolean
  /** A fatura ainda não fechou: pode ganhar compras depois. */
  invoiceOpen: boolean
  rows: StatementRow[]
  check: StatementCheck
  /** Fatura: compras menos estornos lidos. Extrato: entradas menos saídas. */
  linesCents: number
  /** Extrato: saldo final do banco e o saldo do app na mesma data, sem as linhas novas. */
  closingBalance: { date: string; bankCents: number; appCents: number } | null
  /** Linhas importadas antes para esta fatura que sumiram ou mudaram no arquivo novo. */
  missing: Array<{ date: string; description: string; amountCents: number }>
}

/** Resposta ao abrir o arquivo: falta a senha do PDF ou já dá para escolher o destino. */
export type StatementOpened =
  | { step: 'senha'; fileName: string; wrong: boolean }
  | {
      step: 'destino'
      fileName: string
      label: string
      target: 'conta' | 'cartao'
      periodStart: string | null
      periodEnd: string | null
      invoiceMonth: string | null
      /** null: o arquivo não dá pista do mês da fatura, então o usuário informa. */
      closingDate: string | null
      lineCount: number
    }

export const statementPasswordSchema = z
  .object({ password: z.string().min(1, { message: 'Digite a senha do PDF.' }).max(200, { message: 'Senha longa demais.' }) })
  .strict()

export const categoryRuleUpdateSchema = z.object({ id: idSchema, categoryId: idSchema }).strict()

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
    /** Total da fatura digitado pelo usuário, quando o arquivo não traz. */
    typedTotalCents: centsSchema.nullish().transform((v) => v ?? null),
    /** O usuário viu que a soma não bate e quer importar assim mesmo. */
    acceptMismatch: z.boolean().default(false),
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
