/**
 * Planilha Excel (Fase 1): modelo e exportação.
 * Tudo em memória: nenhuma planilha é gravada em disco nos testes.
 */
import { describe, expect, it } from 'vitest'
import * as ExcelJS from 'exceljs'
import type { CardInput, PurchaseInput } from '@shared/schemas/cards'
import {
  FIRST_DATA_ROW,
  HEADER_ROW,
  LISTS,
  LISTS_SHEET_NAME,
  SHEETS,
  SHEET_BY_KEY,
  START_SHEET_NAME,
  SUMMARY_SHEET_NAME,
  type SheetKey
} from '../src/main/spreadsheet/layout'
import { account, expense, income, setup } from './fixtures'

async function load(buffer: Buffer): Promise<ExcelJS.Workbook> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buffer as unknown as ArrayBuffer)
  return wb
}

function sheet(wb: ExcelJS.Workbook, key: SheetKey): ExcelJS.Worksheet {
  const ws = wb.getWorksheet(SHEET_BY_KEY[key].name)
  if (!ws) throw new Error(`aba ${key} não encontrada`)
  return ws
}

/** Linhas de dados (a partir da 3ª), como arrays na ordem das colunas. */
function dataRows(ws: ExcelJS.Worksheet, columns: number): unknown[][] {
  const out: unknown[][] = []
  for (let r = FIRST_DATA_ROW; r <= ws.rowCount; r++) {
    const row = ws.getRow(r)
    const values = Array.from({ length: columns }, (_, i) => {
      const v = row.getCell(i + 1).value
      return v === undefined ? null : v
    })
    if (values.some((v) => v !== null && v !== '')) out.push(values)
  }
  return out
}

const col = (key: SheetKey, colKey: string): number => SHEET_BY_KEY[key].columns.findIndex((c) => c.key === colKey)
const d = (iso: string): Date => new Date(`${iso}T00:00:00Z`)

const card = (o: Partial<CardInput> = {}): CardInput => ({
  name: 'Roxinho',
  institution: 'Nubank',
  limitCents: 500_000,
  closingDay: 3,
  dueDay: 10,
  color: '#8b5cf6',
  ...o
})
const purchase = (cardId: number, categoryId: number, o: Partial<PurchaseInput> = {}): PurchaseInput => ({
  cardId,
  description: 'TV da sala',
  totalCents: 90_000,
  categoryId,
  purchaseDate: '2026-12-05',
  installmentCount: 3,
  ...o
})

describe('Layout da planilha', () => {
  it('cada exemplo tem um valor por coluna e usa só opções das listas', () => {
    for (const def of SHEETS) {
      expect(def.example, def.name).toHaveLength(def.columns.length)
      def.columns.forEach((c, i) => {
        const v = def.example[i]
        if (c.required) expect(v, `${def.name}.${c.key}`).not.toBeNull()
        if (c.list && 'fixed' in c.list && v != null) expect(LISTS[c.list.fixed] as readonly unknown[], `${def.name}.${c.key}`).toContain(v)
      })
    }
  })

  it('nomes de abas e de colunas são únicos', () => {
    const names = SHEETS.map((s) => s.name)
    expect(new Set(names).size).toBe(names.length)
    for (const def of SHEETS) {
      const headers = def.columns.map((c) => c.header)
      expect(new Set(headers).size, def.name).toBe(headers.length)
    }
  })
})

describe('Modelo de planilha', () => {
  it('tem a aba "Comece aqui" primeiro e as abas de dados na ordem', async () => {
    const s = setup()
    const wb = await load(await s.spreadsheet.template())
    const visible = wb.worksheets.filter((w) => w.state !== 'hidden').map((w) => w.name)
    expect(visible).toEqual([START_SHEET_NAME, ...SHEETS.map((x) => x.name)])
    expect(wb.getWorksheet(LISTS_SHEET_NAME)?.state).toBe('hidden')
    expect(wb.getWorksheet(SUMMARY_SHEET_NAME)).toBeUndefined()
  })

  it('cabeçalhos em pt-BR, obrigatórios com *, nota explicativa e congelados', async () => {
    const s = setup()
    const wb = await load(await s.spreadsheet.template())
    for (const def of SHEETS) {
      const ws = sheet(wb, def.key)
      const row = ws.getRow(HEADER_ROW)
      def.columns.forEach((c, i) => {
        const cell = row.getCell(i + 1)
        expect(cell.value).toBe(c.required ? `${c.header} *` : c.header)
        expect(cell.note, `${def.name}.${c.key}`).toBeTruthy()
      })
      expect(ws.views[0]).toMatchObject({ state: 'frozen', ySplit: HEADER_ROW })
    }
  })

  it('traz a linha de exemplo em cinza e as categorias padrão', async () => {
    const s = setup()
    const wb = await load(await s.spreadsheet.template())

    const contas = sheet(wb, 'contas')
    const ex = contas.getRow(FIRST_DATA_ROW)
    expect(ex.getCell(1).value).toBe('Nubank')
    expect(ex.getCell(1).font?.italic).toBe(true)
    expect(ex.getCell(col('contas', 'dataSaldo') + 1).value).toEqual(d('2026-12-01'))

    const cats = dataRows(sheet(wb, 'categorias'), SHEET_BY_KEY.categorias.columns.length)
    // 1 linha de exemplo + 33 categorias padrão (28 despesas, 5 receitas)
    expect(cats).toHaveLength(34)
    expect(cats.map((r) => r[0])).toEqual(expect.arrayContaining(['Mercado', 'Salário', 'Outras receitas']))
    expect(cats.find((r) => r[0] === 'Mercado')).toEqual(['Mercado', 'Despesa', 'Sim', expect.any(String), expect.any(String)])
  })

  it('tem listas suspensas fixas e ligadas às outras abas, e formato de R$ e data', async () => {
    const s = setup()
    const wb = await load(await s.spreadsheet.template())
    const ws = sheet(wb, 'lancamentos')
    const letter = (key: string): string => String.fromCharCode(65 + col('lancamentos', key))
    const dv = (key: string) =>
      (ws as unknown as { dataValidations: { model: Record<string, ExcelJS.DataValidation> } }).dataValidations.model[`${letter(key)}${FIRST_DATA_ROW}`]

    expect(dv('categoria')).toMatchObject({ type: 'list', formulae: ["'Categorias'!$A$3:$A$3000"] })
    expect(dv('conta')).toMatchObject({ type: 'list', formulae: ["'Contas'!$A$3:$A$3000"] })
    expect(dv('tipo')?.type).toBe('list')
    expect(dv('status')?.type).toBe('list')
    expect(dv('data')?.type).toBe('date')

    const compras = sheet(wb, 'compras')
    const cartao = (compras as unknown as { dataValidations: { model: Record<string, ExcelJS.DataValidation> } }).dataValidations.model['B3']
    expect(cartao).toMatchObject({ type: 'list', formulae: ["'Cartões'!$A$3:$A$3000"] })

    expect(ws.getColumn(col('lancamentos', 'valor') + 1).numFmt).toContain('R$')
    expect(ws.getColumn(col('lancamentos', 'data') + 1).numFmt).toBe('dd/mm/yyyy')

    // A aba oculta tem as opções fixas (ex.: tipos de conta).
    const listas = wb.getWorksheet(LISTS_SHEET_NAME)!
    const tipos = Array.from({ length: LISTS.tiposConta.length }, (_, i) => listas.getCell(i + 1, 2).value)
    expect(tipos).toEqual([...LISTS.tiposConta])
  })

  it('não grava nada no banco', async () => {
    const s = setup()
    const before = s.categories.list().length
    await s.spreadsheet.template()
    expect(s.categories.list().length).toBe(before)
    expect(s.accounts.list()).toHaveLength(0)
  })
})

describe('Exportação', () => {
  function populated() {
    const s = setup()
    const nubank = s.accounts.create(account({ initialBalanceCents: 125_000 }))
    const carteira = s.accounts.create(account({ name: 'Carteira', institution: null, type: 'dinheiro', initialBalanceCents: 5_000 }))
    const vr = s.accounts.create(account({ name: 'VR', institution: 'Alelo', type: 'vale_refeicao', monthlyCreditCents: 60_000, creditDay: 5 }))
    s.transactions.create(expense(s.categoryId('Mercado'), nubank.id, { description: 'Feira', amountCents: 4_590, paymentMethod: 'pix', merchant: 'Sacolão' }))
    s.transactions.create(income(s.categoryId('Salário'), nubank.id, { description: 'Salário', amountCents: 300_000, date: '2026-12-06' }))
    s.transactions.create(expense(s.categoryId('Energia elétrica'), null, { description: 'Luz', amountCents: 12_000, status: 'pendente', dueDate: '2026-12-20' }))
    s.transactions.createBenefitCredit({ accountId: vr.id, amountCents: 60_000, date: '2026-12-05' })
    s.transfers.create({ fromAccountId: nubank.id, toAccountId: carteira.id, amountCents: 20_000, date: '2026-12-07', description: 'Saque' })
    const c = s.cards.create(card())
    s.cards.createPurchase(purchase(c.id, s.categoryId('Tecnologia')))
    const inv = s.cards.listInvoices(c.id).find((i) => i.referenceMonth === '2027-01')!
    s.cards.payInvoice({ invoiceId: inv.id, accountId: nubank.id, amountCents: 30_000, date: '2026-12-08' })
    return { s, nubank, carteira, vr, card: c }
  }

  it('exporta contas, lançamentos, compras e pagamentos no layout do modelo', async () => {
    const { s } = populated()
    const wb = await load(await s.spreadsheet.export())

    const contas = dataRows(sheet(wb, 'contas'), SHEET_BY_KEY.contas.columns.length)
    expect(contas.map((r) => r[0])).toEqual(['Nubank', 'Carteira', 'VR'])
    expect(contas[0]!.slice(0, 5)).toEqual(['Nubank', 'Conta digital', 1250, d('2026-12-01'), 'Nubank'])
    expect(contas[2]![col('contas', 'creditoMensal')]).toBe(600)
    expect(contas[2]![col('contas', 'diaCredito')]).toBe(5)

    const lanc = dataRows(sheet(wb, 'lancamentos'), SHEET_BY_KEY.lancamentos.columns.length)
    expect(lanc).toHaveLength(4)
    const feira = lanc.find((r) => r[2] === 'Feira')!
    expect(feira).toEqual([d('2026-12-05'), 'Despesa', 'Feira', 45.9, 'Mercado', 'Nubank', 'Pago/recebido', null, 'Pix', 'Sacolão', null])
    const luz = lanc.find((r) => r[2] === 'Luz')!
    expect(luz[col('lancamentos', 'status')]).toBe('Pendente')
    expect(luz[col('lancamentos', 'conta')]).toBeNull()
    expect(luz[col('lancamentos', 'vencimento')]).toEqual(d('2026-12-20'))
    const credito = lanc.find((r) => r[1] === 'Crédito de VA/VR')!
    expect(credito[col('lancamentos', 'conta')]).toBe('VR')
    expect(credito[col('lancamentos', 'categoria')]).toBeNull()

    const compras = dataRows(sheet(wb, 'compras'), SHEET_BY_KEY.compras.columns.length)
    expect(compras).toEqual([[d('2026-12-05'), 'Roxinho', 'TV da sala', 900, 3, null, 'Tecnologia', d('2027-01-01'), null, null]])

    const transf = dataRows(sheet(wb, 'transferencias'), SHEET_BY_KEY.transferencias.columns.length)
    expect(transf).toEqual([[d('2026-12-07'), 'Nubank', 'Carteira', 200, 'Saque']])

    const pag = dataRows(sheet(wb, 'pagamentosFatura'), SHEET_BY_KEY.pagamentosFatura.columns.length)
    expect(pag).toEqual([[d('2026-12-08'), 'Roxinho', d('2027-01-01'), 'Nubank', 300]])
  })

  it('não traz linha de exemplo', async () => {
    const s = setup()
    const wb = await load(await s.spreadsheet.export())
    expect(dataRows(sheet(wb, 'contas'), SHEET_BY_KEY.contas.columns.length)).toHaveLength(0)
    expect(dataRows(sheet(wb, 'lancamentos'), SHEET_BY_KEY.lancamentos.columns.length)).toHaveLength(0)
  })

  it('exporta dívidas com pagamentos e investimentos com valores', async () => {
    const s = setup()
    const a = s.accounts.create(account({ initialBalanceCents: 500_000 }))
    const debt = s.debts.create({
      name: 'Empréstimo',
      creditor: 'Banco X',
      originalAmountCents: 1_200_000,
      balanceCents: 800_000,
      balanceDate: '2026-12-01',
      monthlyInterestBp: 199,
      contractDate: '2026-01-15',
      installmentCount: 24,
      installmentCents: 60_000,
      paidInstallmentsBefore: 8
    })
    s.debts.pay({ debtId: debt.id, accountId: a.id, amountCents: 60_000, principalCents: 45_000, date: '2026-12-10' })
    const inv = s.investments.create({ name: 'CDB', type: 'cdb', applicationDate: '2026-06-01', initialAmountCents: 500_000 })
    s.investments.setValuation({ investmentId: inv.id, date: '2026-12-01', valueCents: 523_040 })

    const wb = await load(await s.spreadsheet.export())
    const dividas = dataRows(sheet(wb, 'dividas'), SHEET_BY_KEY.dividas.columns.length)
    expect(dividas[0]).toEqual(['Empréstimo', 12000, 8000, d('2026-12-01'), d('2026-01-15'), 'Banco X', 1.99, null, 24, 600, 8, 'Ativa', null])

    const pags = dataRows(sheet(wb, 'pagamentosDivida'), SHEET_BY_KEY.pagamentosDivida.columns.length)
    expect(pags).toEqual([[d('2026-12-10'), 'Empréstimo', 600, 450, 'Nubank', 9, 'Não', null]])

    const invs = dataRows(sheet(wb, 'investimentos'), SHEET_BY_KEY.investimentos.columns.length)
    expect(invs).toEqual([['CDB', 'CDB', d('2026-06-01'), null, null, null]])
    const movs = dataRows(sheet(wb, 'movInvestimentos'), SHEET_BY_KEY.movInvestimentos.columns.length)
    expect(movs).toEqual([[d('2026-06-01'), 'CDB', 'Aplicação', 5000, null, 'Saldo já investido antes do app']])
    const vals = dataRows(sheet(wb, 'valoresInvestimentos'), SHEET_BY_KEY.valoresInvestimentos.columns.length)
    expect(vals).toEqual([[d('2026-12-01'), 'CDB', 5230.4, null]])
  })

  it('ajusta nomes repetidos para as referências entre abas não se confundirem', async () => {
    const s = setup()
    const a1 = s.accounts.create(account({ name: 'Nubank' }))
    s.accounts.setArchived(a1.id, true)
    const a2 = s.accounts.create(account({ name: 'Nubank' }))
    s.transactions.create(expense(s.categoryId('Mercado'), a2.id))
    const wb = await load(await s.spreadsheet.export())
    const contas = dataRows(sheet(wb, 'contas'), SHEET_BY_KEY.contas.columns.length)
    expect(contas.map((r) => r[0])).toEqual(['Nubank', 'Nubank (2)'])
    expect(contas[0]![col('contas', 'arquivada')]).toBe('Sim')
    const lanc = dataRows(sheet(wb, 'lancamentos'), SHEET_BY_KEY.lancamentos.columns.length)
    expect(lanc[0]![col('lancamentos', 'conta')]).toBe('Nubank (2)')
  })

  it('tem a aba Resumo protegida com saldos e patrimônio', async () => {
    const { s } = populated()
    const wb = await load(await s.spreadsheet.export())
    const ws = wb.getWorksheet(SUMMARY_SHEET_NAME)!
    expect(ws).toBeTruthy()
    const text = ws
      .getSheetValues()
      .flat()
      .filter((v) => typeof v === 'string')
    expect(text).toEqual(expect.arrayContaining(['Patrimônio líquido', 'Nubank', 'Carteira', 'VR']))
    const sheetProtection = (ws as unknown as { sheetProtection?: { sheet?: boolean } }).sheetProtection
    expect(sheetProtection?.sheet).toBe(true)
    // Saldo atual do Nubank: 1250 − 45,90 + 3000 − 200 − 300
    const nubankRow = ws.getRows(1, ws.rowCount)!.find((r) => r.getCell(2).value === 'Nubank')!
    expect(nubankRow.getCell(4).value).toBe(3704.1)
  })

  it('não altera nada no banco', async () => {
    const { s } = populated()
    const before = JSON.stringify([s.accounts.list(), s.categories.list(), s.cards.list()])
    await s.spreadsheet.export()
    expect(JSON.stringify([s.accounts.list(), s.categories.list(), s.cards.list()])).toBe(before)
  })
})
