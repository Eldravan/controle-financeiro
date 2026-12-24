/** Leitura de CSV. As colunas são achadas pelo nome no cabeçalho, nunca pela ordem. */
import { DomainError } from '@shared/errors'
import { norm } from '../spreadsheet/cells'
import { MAX_CELL_CHARS, MAX_CSV_COLUMNS, MAX_LINES } from './limits'

export interface CsvTable {
  /** Cabeçalho sem acentos e em minúsculas. */
  header: string[]
  rows: string[][]
}

export function parseCsv(input: string): CsvTable {
  const text = input.replace(/^\uFEFF/, '')
  const delimiter = findDelimiter(text)
  const records: string[][] = []
  let record: string[] = []
  let cell = ''
  let quoted = false
  let wasQuoted = false

  const endCell = (): void => {
    if (cell.length > MAX_CELL_CHARS || record.length >= MAX_CSV_COLUMNS) throw new DomainError('O arquivo CSV tem um formato que o app não reconhece.')
    record.push(wasQuoted ? cell : cell.trim())
    cell = ''
    wasQuoted = false
  }
  const endRecord = (): void => {
    endCell()
    if (record.some((c) => c !== '')) records.push(record)
    record = []
    if (records.length > MAX_LINES + 1) throw new DomainError('O arquivo tem linhas demais. Baixe um período menor.')
  }

  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      if (c !== '"') cell += c
      else if (text[i + 1] === '"') {
        cell += '"'
        i++
      } else quoted = false
    } else if (c === '"' && cell.trim() === '') {
      cell = ''
      quoted = true
      wasQuoted = true
    } else if (c === delimiter) endCell()
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      endRecord()
    } else cell += c
  }
  if (quoted) throw new DomainError('O arquivo CSV está incompleto. Baixe de novo no site do banco.')
  if (cell !== '' || record.length) endRecord()

  const header = records[0]
  if (!header || header.length < 2) throw new DomainError('O app não reconhece este arquivo. Use o OFX, CSV ou PDF baixado do banco.')
  const rows = records.slice(1)
  const wrong = rows.findIndex((r) => r.length !== header.length)
  if (wrong >= 0) throw new DomainError(`A linha ${wrong + 2} do CSV não tem o mesmo número de colunas do cabeçalho.`)
  return { header: header.map(norm), rows }
}

function findDelimiter(text: string): string {
  const first = text.slice(0, 10_000).split(/\r?\n/).find((l) => l.trim() !== '') ?? ''
  const count = (d: string): number => first.split(d).length
  return [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0]!
}
