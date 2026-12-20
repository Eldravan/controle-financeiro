/**
 * Montagem da planilha (.xlsx) a partir do layout: abas, estilos, notas, listas
 * suspensas e validações. Usado tanto pelo modelo vazio quanto pela exportação.
 * Tudo acontece em memória; quem grava o arquivo é o processo principal, no
 * lugar escolhido pelo usuário.
 */
import * as ExcelJS from 'exceljs'
import {
  BANNER_ROW,
  FILL_ORDER,
  FIRST_DATA_ROW,
  HEADER_ROW,
  LAST_FORMATTED_ROW,
  LISTS,
  LISTS_SHEET_NAME,
  SHEETS,
  SHEET_BY_KEY,
  START_SHEET_NAME,
  type ColumnDef,
  type ListName,
  type SheetDef,
  type SheetKey
} from './layout'

export type CellValue = string | number | Date | null
export type SheetRows = Partial<Record<SheetKey, CellValue[][]>>

const NUM_FMT: Record<ColumnDef['type'], string | undefined> = {
  text: '@',
  money: '"R$" #,##0.00',
  signedMoney: '"R$" #,##0.00;[Red]-"R$" #,##0.00',
  date: 'dd/mm/yyyy',
  month: 'mm/yyyy',
  int: '0',
  percent: '0.00'
}

const BLUE = '1D4ED8'
const INK = '0F172A'
const MUTED = '64748B'

const fill = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: `FF${argb}` } })
const font = (o: Partial<ExcelJS.Font> = {}): Partial<ExcelJS.Font> => ({ name: 'Calibri', size: 11, ...o })

/** Clareia uma cor hex (0 = igual, 1 = branco). */
function tint(hex: string, amount: number): string {
  const n = parseInt(hex, 16)
  const ch = (shift: number): string => {
    const c = (n >> shift) & 255
    return Math.round(c + (255 - c) * amount)
      .toString(16)
      .padStart(2, '0')
  }
  return `${ch(16)}${ch(8)}${ch(0)}`.toUpperCase()
}

function colLetter(index1: number): string {
  let n = index1
  let s = ''
  while (n > 0) {
    const r = (n - 1) % 26
    s = String.fromCharCode(65 + r) + s
    n = Math.floor((n - 1) / 26)
  }
  return s
}

const quoteSheet = (name: string): string => `'${name.replace(/'/g, "''")}'`

/** Faixa da lista fixa na aba oculta "Listas". */
function listRange(name: ListName): string {
  const keys = Object.keys(LISTS) as ListName[]
  const col = colLetter(keys.indexOf(name) + 1)
  return `${LISTS_SHEET_NAME}!$${col}$1:$${col}$${LISTS[name].length}`
}

/** Faixa com os nomes cadastrados em outra aba (1ª coluna). */
function sheetNamesRange(key: SheetKey): string {
  return `${quoteSheet(SHEET_BY_KEY[key].name)}!$A$${FIRST_DATA_ROW}:$A$${LAST_FORMATTED_ROW}`
}

function addListsSheet(wb: ExcelJS.Workbook): void {
  const ws = wb.addWorksheet(LISTS_SHEET_NAME, { state: 'hidden' })
  ;(Object.keys(LISTS) as ListName[]).forEach((name, i) => {
    LISTS[name].forEach((value, r) => {
      ws.getCell(r + 1, i + 1).value = value
    })
  })
}

function validationFor(col: ColumnDef): ExcelJS.DataValidation | null {
  const base = { allowBlank: true, showErrorMessage: true, errorStyle: 'stop' as const, errorTitle: col.header }
  if (col.list) {
    const ref = 'fixed' in col.list ? listRange(col.list.fixed) : sheetNamesRange(col.list.sheet)
    return { ...base, type: 'list', formulae: [ref], error: 'Escolha um valor da lista.' }
  }
  switch (col.type) {
    case 'int':
      return {
        ...base,
        type: 'whole',
        operator: 'between',
        formulae: [col.min ?? 0, col.max ?? 1_000_000],
        error: `Digite um número inteiro de ${col.min ?? 0} a ${col.max ?? 1_000_000}.`
      }
    case 'money':
      return { ...base, type: 'decimal', operator: 'greaterThanOrEqual', formulae: [0], error: 'Digite um valor positivo. Ex.: 45,90' }
    case 'percent':
      return { ...base, type: 'decimal', operator: 'between', formulae: [col.min ?? 0, col.max ?? 1000], error: 'Digite um percentual. Ex.: 1,99' }
    case 'date':
    case 'month':
      return {
        ...base,
        type: 'date',
        operator: 'between',
        formulae: [new Date(Date.UTC(1990, 0, 1)), new Date(Date.UTC(2100, 11, 31))],
        error: col.type === 'date' ? 'Digite uma data no formato DD/MM/AAAA.' : 'Digite o mês no formato MM/AAAA.'
      }
    case 'text':
      return col.maxLength
        ? { ...base, type: 'textLength', operator: 'lessThanOrEqual', formulae: [col.maxLength], error: `No máximo ${col.maxLength} caracteres.` }
        : null
    default:
      return null
  }
}

interface DataSheetOptions {
  rows: CellValue[][]
  withExample: boolean
}

function addDataSheet(wb: ExcelJS.Workbook, def: SheetDef, opts: DataSheetOptions): void {
  const ws = wb.addWorksheet(def.name, {
    properties: { tabColor: { argb: `FF${def.color}` } },
    views: [{ state: 'frozen', xSplit: 0, ySplit: HEADER_ROW, showGridLines: true }]
  })
  const n = def.columns.length
  const last = colLetter(n)

  def.columns.forEach((col, i) => {
    const c = ws.getColumn(i + 1)
    c.width = col.width
    const fmt = NUM_FMT[col.type]
    if (fmt) c.numFmt = fmt
  })

  // Faixa explicativa.
  ws.mergeCells(`A${BANNER_ROW}:${last}${BANNER_ROW}`)
  const banner = ws.getCell(`A${BANNER_ROW}`)
  banner.value = `${def.banner}   Colunas com * são obrigatórias. Passe o mouse no cabeçalho para ver a explicação.`
  banner.font = font({ bold: true, color: { argb: `FF${INK}` } })
  banner.fill = fill(tint(def.color, 0.85))
  banner.alignment = { wrapText: true, vertical: 'middle', horizontal: 'left', indent: 1 }
  ws.getRow(BANNER_ROW).height = 48

  // Cabeçalhos com nota.
  const header = ws.getRow(HEADER_ROW)
  header.height = 32
  def.columns.forEach((col, i) => {
    const cell = header.getCell(i + 1)
    cell.value = col.required ? `${col.header} *` : col.header
    cell.font = font({ bold: true, color: { argb: col.required ? 'FFFFFFFF' : `FF${INK}` } })
    cell.fill = fill(col.required ? def.color : tint(def.color, 0.7))
    cell.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' }
    cell.border = { bottom: { style: 'medium', color: { argb: `FF${def.color}` } } }
    cell.note = {
      texts: [
        { font: { bold: true, size: 10 }, text: `${col.header}${col.required ? ' (obrigatório)' : ' (opcional)'}\n` },
        { font: { size: 10 }, text: col.note }
      ]
    }
  })

  // Listas suspensas e validações para as linhas de dados.
  def.columns.forEach((col, i) => {
    const v = validationFor(col)
    if (!v) return
    const letter = colLetter(i + 1)
    ;(ws as unknown as { dataValidations: { add: (range: string, v: ExcelJS.DataValidation) => void } }).dataValidations.add(
      `${letter}${FIRST_DATA_ROW}:${letter}${LAST_FORMATTED_ROW}`,
      v
    )
  })

  let r = FIRST_DATA_ROW
  if (opts.withExample) {
    const row = ws.getRow(r)
    def.example.forEach((value, i) => {
      const cell = row.getCell(i + 1)
      cell.value = value
      cell.font = font({ italic: true, color: { argb: 'FF8A94A6' } })
      const fmt = NUM_FMT[def.columns[i]!.type]
      if (fmt) cell.numFmt = fmt
    })
    row.getCell(1).note = 'Linha de EXEMPLO (cinza). Pode apagar ou deixar: enquanto ela continuar igual, o app ignora.\nSe você escrever por cima, ela passa a valer como um dado seu.'
    r++
  }
  for (const values of opts.rows) {
    const row = ws.getRow(r++)
    values.forEach((value, i) => {
      const cell = row.getCell(i + 1)
      cell.value = value
      const fmt = NUM_FMT[def.columns[i]!.type]
      if (fmt) cell.numFmt = fmt
    })
  }

  ws.autoFilter = { from: { row: HEADER_ROW, column: 1 }, to: { row: HEADER_ROW, column: n } }
}

function addStartSheet(wb: ExcelJS.Workbook, mode: 'modelo' | 'exportacao', exportedAt?: string): void {
  const ws = wb.addWorksheet(START_SHEET_NAME, {
    properties: { tabColor: { argb: `FF${BLUE}` } },
    views: [{ showGridLines: false }]
  })
  ws.getColumn(1).width = 3
  ws.getColumn(2).width = 6
  ws.getColumn(3).width = 30
  ws.getColumn(4).width = 62
  ws.getColumn(5).width = 46

  let r = 2
  const line = (text: string, o: { bold?: boolean; size?: number; color?: string; italic?: boolean; height?: number } = {}): void => {
    ws.mergeCells(`B${r}:E${r}`)
    const c = ws.getCell(`B${r}`)
    c.value = text
    c.font = font({ bold: o.bold, size: o.size ?? 11, italic: o.italic, color: { argb: `FF${o.color ?? INK}` } })
    c.alignment = { wrapText: true, vertical: 'middle' }
    if (o.height) ws.getRow(r).height = o.height
    r++
  }
  const section = (title: string): void => {
    r++
    ws.mergeCells(`B${r}:E${r}`)
    const c = ws.getCell(`B${r}`)
    c.value = title
    c.font = font({ bold: true, size: 13, color: { argb: 'FFFFFFFF' } })
    c.fill = fill(BLUE)
    c.alignment = { vertical: 'middle', indent: 1 }
    ws.getRow(r).height = 22
    r++
  }

  line('Planilha do Controle Financeiro', { bold: true, size: 20, color: BLUE, height: 34 })
  if (mode === 'modelo') {
    line('Preencha seus dados aqui e depois importe no app: Configurações → Planilha Excel → Importar planilha.', { size: 12, height: 20 })
    line('O app confere tudo antes de gravar e mostra, linha por linha, o que precisar de correção. Nada é gravado pela metade.', { color: MUTED })
  } else {
    line(`Seus dados exportados do app em ${exportedAt ?? ''}. Você pode editar e importar de volta pelo mesmo menu.`, { size: 12, height: 20 })
    line('A aba "Resumo" mostra os saldos na data da exportação e é só para consulta.', { color: MUTED })
  }

  section('Como preencher, em 5 passos')
  ;[
    '1. Comece pela aba Contas: uma linha para cada lugar onde você tem dinheiro, com o saldo de uma data que você saiba.',
    '2. Se usa cartão de crédito, preencha a aba Cartões.',
    '3. Registre o dia a dia na aba Lançamentos e as compras do cartão na aba Compras no cartão.',
    '4. Preencha as outras abas só se fizer sentido para você (dívidas, investimentos…). Aba vazia não tem problema.',
    '5. Salve o arquivo e importe no app.'
  ].forEach((t) => line(t))

  section('As abas, na ordem sugerida')
  const head = ws.getRow(r)
  ;['', 'Aba', 'O que vai nela', 'Quando preencher'].forEach((t, i) => {
    if (!t) return
    const c = head.getCell(i + 2)
    c.value = t
    c.font = font({ bold: true, color: { argb: `FF${INK}` } })
    c.fill = fill('E2E8F0')
  })
  head.getCell(2).value = 'Nº'
  head.getCell(2).font = font({ bold: true })
  head.getCell(2).fill = fill('E2E8F0')
  r++
  FILL_ORDER.forEach(({ sheet, when }, i) => {
    const def = SHEET_BY_KEY[sheet]
    const row = ws.getRow(r)
    row.getCell(2).value = i + 1
    row.getCell(2).alignment = { horizontal: 'center', vertical: 'top' }
    row.getCell(3).value = { text: def.name, hyperlink: `#${quoteSheet(def.name)}!A1` }
    row.getCell(3).font = font({ bold: true, underline: true, color: { argb: `FF${def.color}` } })
    row.getCell(4).value = def.banner.replace(/^[^—]+—\s*/, '')
    row.getCell(5).value = when
    ;[3, 4, 5].forEach((c) => (row.getCell(c).alignment = { wrapText: true, vertical: 'top' }))
    row.height = 46
    r++
  })

  section('Regras de formato')
  ;[
    'Valores: só números, com vírgula nos centavos. Ex.: 1250,00 ou R$ 1.250,00. Não use valor negativo (só no "Ajuste de saldo" e no saldo inicial de conta bancária).',
    'Datas: DD/MM/AAAA. Ex.: 05/12/2026.  Meses (faturas): MM/AAAA. Ex.: 01/2027.',
    'Colunas com * (cabeçalho escuro) são obrigatórias. As claras são opcionais.',
    'Onde houver uma setinha na célula, escolha da lista suspensa: tipo de conta, categoria, conta, cartão…',
    'As listas de Conta, Cartão, Categoria, Dívida e Investimento vêm dos nomes das próprias abas. Por isso, escreva cada nome igual nas outras abas e não repita nomes.',
    'A linha cinza logo abaixo dos cabeçalhos é só um exemplo. Enquanto ela continuar igual, o app ignora.',
    'Não renomeie as abas nem os cabeçalhos: é por eles que o app encontra cada informação.',
    'O planejamento mensal (limites e metas) não faz parte da planilha: ele continua sendo feito dentro do app.'
  ].forEach((t) => line(`•  ${t}`, { height: 30 }))

  section('Exemplo comentado')
  ;[
    'Você tem R$ 1.250,00 no Nubank em 01/12/2026 → aba Contas: Nubank | Conta digital | 1250,00 | 01/12/2026.',
    'Pagou a feira com Pix → aba Lançamentos: 05/12/2026 | Despesa | Feira da semana | 45,90 | Mercado | Nubank | Pago/recebido.',
    'Comprou uma TV de R$ 900,00 em 3x no cartão → aba Compras no cartão: 05/12/2026 | Nubank Roxinho | TV da sala | 900,00 | 3 | Tecnologia.',
    'Pagou a fatura → aba Pagamentos de fatura. Ela NÃO vira despesa de novo: as compras já foram contadas.',
    'Sacou R$ 200,00 → aba Transferências: do Nubank para a Carteira. Não é receita nem despesa.'
  ].forEach((t) => line(`•  ${t}`, { height: 30 }))

  section('Privacidade')
  line('Esta planilha fica só no seu computador e NÃO é criptografada: quem tiver o arquivo consegue ler seus dados. Guarde com cuidado e apague cópias que não usar mais.', {
    height: 32
  })
}

export interface BuildOptions {
  mode: 'modelo' | 'exportacao'
  rows: SheetRows
  exportedAt?: string
  /** Acrescenta abas extras depois das de dados (ex.: Resumo). */
  extra?: (wb: ExcelJS.Workbook) => void | Promise<void>
}

export async function buildWorkbook(opts: BuildOptions): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'Controle Financeiro'
  wb.created = new Date(0)
  wb.modified = new Date(0)
  wb.calcProperties = { fullCalcOnLoad: false }

  addStartSheet(wb, opts.mode, opts.exportedAt)
  for (const def of SHEETS) {
    addDataSheet(wb, def, { rows: opts.rows[def.key] ?? [], withExample: opts.mode === 'modelo' })
  }
  if (opts.extra) await opts.extra(wb)
  addListsSheet(wb)

  const buffer = await wb.xlsx.writeBuffer()
  return Buffer.from(buffer as ArrayBuffer)
}

export { ExcelJS }
