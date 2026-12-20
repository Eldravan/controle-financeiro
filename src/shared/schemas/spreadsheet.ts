import { z } from 'zod'

/** Problema encontrado na análise da planilha, pronto para mostrar ao usuário. */
export interface SpreadsheetProblem {
  /** Nome da aba como aparece na planilha (ou "Arquivo" para problemas gerais). */
  sheet: string
  /** Número da linha no Excel; null quando o problema é da aba ou do arquivo. */
  row: number | null
  /** Cabeçalho da coluna; null quando não se aplica. */
  column: string | null
  message: string
  /**
   * Erros que impedem até a importação "só das linhas válidas"
   * (ex.: arquivo inválido, cabeçalho faltando, saldo final negativo).
   */
  blocking: boolean
}

/** Linha que parece já existir no app; só entra se o usuário marcar. */
export interface SpreadsheetDuplicate {
  /** Identificador estável dentro da análise: "<aba>:<linha>". */
  id: string
  sheet: string
  row: number
  description: string
}

export interface SpreadsheetSheetSummary {
  sheet: string
  /** Registros novos que serão criados. */
  created: number
  /** Cadastros que já existiam no app e serão reaproveitados (contas, cartões…). */
  reused: number
  duplicates: number
  errors: number
}

export interface SpreadsheetAnalysis {
  /** Token de uso único que autoriza a importação desta análise. */
  token: string
  fileName: string
  sheets: SpreadsheetSheetSummary[]
  problems: SpreadsheetProblem[]
  duplicates: SpreadsheetDuplicate[]
  totalCreated: number
  /** Sem erros e com algo a importar. */
  canImport: boolean
  /** Há erros, mas dá para importar só as linhas válidas sem quebrar referências. */
  canImportValidOnly: boolean
}

export const spreadsheetImportSchema = z
  .object({
    token: z.string().uuid(),
    /** Ids de duplicados (da análise) que o usuário marcou para incluir. */
    includeDuplicates: z.array(z.string().max(80)).max(50_000).default([]),
    /** Importa só as linhas sem erro (as que dependem de linhas com erro também ficam de fora). */
    onlyValid: z.boolean().default(false)
  })
  .strict()
export type SpreadsheetImportInput = z.input<typeof spreadsheetImportSchema>

export interface SpreadsheetImportResult {
  totalCreated: number
  sheets: Array<{ sheet: string; created: number }>
}

/** Resultado de salvar uma planilha: só o nome do arquivo, nunca o caminho. */
export type SpreadsheetSaveResult = { saved: false } | { saved: true; fileName: string }
