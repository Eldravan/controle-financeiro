/**
 * Leitura da planilha para a importação: localiza as abas e colunas do modelo
 * pelo nome, converte cada célula e ignora linhas vazias e a linha de exemplo.
 * Não grava nada; só produz linhas convertidas e problemas.
 */
import * as ExcelJS from 'exceljs'
import { DomainError } from '@shared/errors'
import type { SpreadsheetProblem } from '@shared/schemas/spreadsheet'
import { convert, norm, rawValue, type Raw } from './cells'
import { NON_DATA_SHEETS, SHEETS, type SheetDef, type SheetKey } from './layout'
import { assertSafeXlsx } from './zipGuard'

export const MAX_DATA_ROWS = 50_000

export interface ParsedRow {
  /** Número da linha no Excel. */
  row: number
  values: Record<string, unknown>
  errors: Array<{ column: string; message: string }>
}

export interface ParsedSheet {
  def: SheetDef
  present: boolean
  rows: ParsedRow[]
}

export interface ParsedWorkbook {
  sheets: Record<SheetKey, ParsedSheet>
  problems: SpreadsheetProblem[]
}

const FILE = 'Arquivo'

function headerKey(text: string): string {
  return norm(text.replace(/\*/g, ''))
}

function sameAsExample(def: SheetDef, raws: Raw[]): boolean {
  return def.example.every((ex, i) => {
    const r = raws[i] ?? null
    if (ex == null) return r == null
    if (r == null) return false
    if (ex instanceof Date) return r instanceof Date && Math.abs(r.getTime() - ex.getTime()) < 86_400_000 / 2
    if (typeof ex === 'number') return typeof r === 'number' && Math.abs(r - ex) < 1e-9
    return typeof r === 'string' && norm(r) === norm(ex)
  })
}

export async function readWorkbook(buffer: Uint8Array): Promise<ParsedWorkbook> {
  assertSafeXlsx(buffer)

  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer)
  } catch {
    throw new DomainError('Não foi possível ler a planilha. Abra o arquivo no Excel, salve como .xlsx e tente de novo.')
  }

  const problems: SpreadsheetProblem[] = []
  const byName = new Map(wb.worksheets.map((ws) => [norm(ws.name), ws]))
  const sheets = {} as Record<SheetKey, ParsedSheet>
  let totalRows = 0
  let found = 0

  for (const def of SHEETS) {
    const ws = byName.get(norm(def.name))
    const parsed: ParsedSheet = { def, present: !!ws, rows: [] }
    sheets[def.key] = parsed
    if (!ws) continue
    found++

    // Cabeçalho: a primeira linha (até a 5ª) que tenha as colunas obrigatórias.
    const wanted = new Map(def.columns.map((c) => [headerKey(c.header), c]))
    let headerRow = -1
    let colIndex = new Map<string, number>()
    for (let r = 1; r <= Math.min(5, ws.rowCount); r++) {
      const map = new Map<string, number>()
      ws.getRow(r).eachCell({ includeEmpty: false }, (cell, c) => {
        const v = rawValue(cell.value)
        if (typeof v === 'string') {
          const col = wanted.get(headerKey(v))
          if (col && !map.has(col.key)) map.set(col.key, c)
        }
      })
      if (map.size > colIndex.size) {
        colIndex = map
        headerRow = r
      }
      if (def.columns.filter((c) => c.required).every((c) => map.has(c.key))) break
    }
    const missing = def.columns.filter((c) => c.required && !colIndex.has(c.key))
    if (headerRow < 0 || missing.length) {
      problems.push({
        sheet: def.name,
        row: headerRow < 0 ? null : headerRow,
        column: null,
        message:
          headerRow < 0
            ? 'Não encontrei os cabeçalhos desta aba. Não renomeie nem apague os cabeçalhos do modelo.'
            : `Faltam as colunas obrigatórias: ${missing.map((c) => c.header).join(', ')}. Não renomeie nem apague os cabeçalhos do modelo.`,
        blocking: true
      })
      continue
    }

    const last = ws.actualRowCount > 0 ? ws.rowCount : 0
    if (totalRows + Math.max(0, last - headerRow) > MAX_DATA_ROWS * 2) {
      throw new DomainError(`A planilha passa de ${MAX_DATA_ROWS.toLocaleString('pt-BR')} linhas. Divida em partes menores.`)
    }
    for (let r = headerRow + 1; r <= last; r++) {
      const row = ws.getRow(r)
      const raws: Raw[] = []
      const errors: ParsedRow['errors'] = []
      def.columns.forEach((col, i) => {
        const c = colIndex.get(col.key)
        const raw = c == null ? null : rawValue(row.getCell(c).value)
        if (raw !== null && typeof raw === 'object' && !(raw instanceof Date)) {
          errors.push({ column: col.header, message: raw.error })
          raws[i] = null
        } else {
          raws[i] = raw as Raw
        }
      })
      if (errors.length === 0 && raws.every((v) => v == null)) continue
      if (r === headerRow + 1 && errors.length === 0 && sameAsExample(def, raws)) continue

      const values: Record<string, unknown> = {}
      def.columns.forEach((col, i) => {
        const raw = raws[i] ?? null
        if (raw == null) {
          values[col.key] = null
          if (col.required && !errors.some((e) => e.column === col.header)) {
            errors.push({ column: col.header, message: 'preencha esta coluna (obrigatória)' })
          }
          return
        }
        const conv = convert(col, raw)
        if (conv.ok) values[col.key] = conv.value
        else {
          values[col.key] = null
          errors.push({ column: col.header, message: conv.message })
        }
      })
      parsed.rows.push({ row: r, values, errors })
      totalRows++
      if (totalRows > MAX_DATA_ROWS) {
        throw new DomainError(`A planilha passa de ${MAX_DATA_ROWS.toLocaleString('pt-BR')} linhas. Divida em partes menores.`)
      }
    }
  }

  if (found === 0) {
    const others = wb.worksheets.map((w) => w.name).filter((n) => !NON_DATA_SHEETS.includes(n))
    problems.push({
      sheet: FILE,
      row: null,
      column: null,
      message: `Não encontrei nenhuma aba do modelo${others.length ? ` (abas encontradas: ${others.slice(0, 5).join(', ')})` : ''}. Use o modelo baixado pelo app.`,
      blocking: true
    })
  }
  return { sheets, problems }
}
