/**
 * Planilha Excel (Fase 2): importação com análise, duplicados e transação única.
 * Todas as planilhas são montadas em memória; nada é gravado em disco.
 */
import { describe, expect, it, vi } from 'vitest'
import * as ExcelJS from 'exceljs'
import JSZip from 'jszip'
import type { CardInput, PurchaseInput } from '@shared/schemas/cards'
import { FIRST_DATA_ROW, SHEETS, SHEET_BY_KEY, type SheetKey } from '../src/main/spreadsheet/layout'
import { account, expense, income, setup } from './fixtures'

type Cell = string | number | Date | null | { formula: string; result?: unknown }
type Fill = Partial<Record<SheetKey, Cell[][]>>

const d = (iso: string): Date => new Date(`${iso}T00:00:00Z`)

/** Modelo do app preenchido: as linhas entram no lugar da linha de exemplo (categorias: depois das padrão). */
async function sheetFrom(s: ReturnType<typeof setup>, fill: Fill, opts: { keepExamples?: boolean } = {}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load((await s.spreadsheet.template()) as unknown as ArrayBuffer)
  for (const def of SHEETS) {
    const ws = wb.getWorksheet(def.name)!
    const rows = fill[def.key] ?? []
    let r = def.key === 'categorias' || opts.keepExamples ? ws.rowCount + 1 : FIRST_DATA_ROW
    if (!opts.keepExamples && def.key !== 'categorias' && rows.length === 0) continue
    for (const values of rows) {
      const row = ws.getRow(r++)
      for (let i = 0; i < def.columns.length; i++) row.getCell(i + 1).value = (values[i] ?? null) as ExcelJS.CellValue
    }
  }
  return Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer)
}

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

/** Banco com um pouco de tudo, para a ida e volta. */
function populated() {
  const s = setup()
  const nubank = s.accounts.create(account({ initialBalanceCents: 125_000, initialBalanceDate: '2026-06-01' }))
  const carteira = s.accounts.create(account({ name: 'Carteira', institution: null, type: 'dinheiro', initialBalanceCents: 5_000, initialBalanceDate: '2026-06-01' }))
  const vr = s.accounts.create(account({ name: 'VR', institution: 'Alelo', type: 'vale_refeicao', monthlyCreditCents: 60_000, creditDay: 5, initialBalanceDate: '2026-06-01' }))
  const velha = s.accounts.create(account({ name: 'Conta antiga', type: 'corrente', initialBalanceDate: '2026-06-01', color: '#64748b' }))
  s.accounts.setArchived(velha.id, true)
  const academia = s.categories.create({ name: 'Academia', kind: 'despesa', color: '#ec4899', icon: 'dumbbell', food: false })

  s.transactions.create(expense(s.categoryId('Mercado'), nubank.id, { description: 'Feira', amountCents: 4_590, paymentMethod: 'pix', merchant: 'Sacolão', notes: 'semana 1' }))
  s.transactions.create(income(s.categoryId('Salário'), nubank.id, { description: 'Salário', amountCents: 300_000, date: '2026-12-06' }))
  s.transactions.create(expense(s.categoryId('Energia elétrica'), null, { description: 'Luz', amountCents: 12_000, status: 'pendente', dueDate: '2026-12-20' }))
  s.transactions.create(expense(academia.id, nubank.id, { description: 'Mensalidade', amountCents: 9_990, date: '2026-12-02' }))
  s.transactions.createBenefitCredit({ accountId: vr.id, amountCents: 60_000, date: '2026-12-05' })
  s.transactions.create(expense(s.categoryId('Restaurantes'), vr.id, { description: 'Almoço', amountCents: 3_500, date: '2026-12-06' }))
  s.accounts.adjust({ id: carteira.id, targetBalanceCents: 4_000, date: '2026-12-01', description: 'Conferência' })
  s.transfers.create({ fromAccountId: nubank.id, toAccountId: carteira.id, amountCents: 20_000, date: '2026-12-07', description: 'Saque' })

  const c = s.cards.create(card())
  s.cards.createPurchase(purchase(c.id, s.categoryId('Tecnologia')))
  s.cards.createPurchase(purchase(c.id, s.categoryId('Viagens'), { description: 'Passagem', totalCents: 120_000, installmentCount: 10, purchaseDate: '2026-11-20', firstInvoiceMonth: '2026-12', notes: 'férias' }))
  // Compra em andamento antes do app: 10x com 4 já pagas.
  s.cards.createPurchase(purchase(c.id, s.categoryId('Tecnologia'), { description: 'Geladeira', totalCents: 250_000, installmentCount: 10, purchaseDate: '2026-08-20', paidInstallmentsBefore: 4 }))
  // O banco pôs a sobra dos centavos toda na 1ª parcela.
  s.cards.createPurchase(purchase(c.id, s.categoryId('Lazer'), { description: 'Ingresso', totalCents: 10_005, installmentCount: 6, firstInstallmentCents: 1_670 }))
  const inv = s.cards.listInvoices(c.id).find((i) => i.referenceMonth === '2027-01')!
  s.cards.payInvoice({ invoiceId: inv.id, accountId: nubank.id, amountCents: inv.totalCents, date: '2026-12-08' })
  // Estorno numa fatura já paga: a sobra passa para a fatura seguinte.
  s.cards.createCredit({ cardId: c.id, description: 'Estorno TV', amountCents: 8_000, categoryId: s.categoryId('Tecnologia'), date: '2026-12-10', invoiceMonth: '2027-01', notes: 'avaria' })

  const debt = s.debts.create({
    name: 'Empréstimo',
    creditor: 'Banco X',
    originalAmountCents: 1_200_000,
    balanceCents: 800_000,
    balanceDate: '2026-11-01',
    monthlyInterestBp: 199,
    contractDate: '2026-01-15',
    installmentCount: 24,
    installmentCents: 60_000,
    paidInstallmentsBefore: 8,
    status: 'renegociada'
  })
  s.debts.pay({ debtId: debt.id, accountId: nubank.id, amountCents: 60_000, principalCents: 45_000, date: '2026-11-10' })
  s.debts.setBalance({ id: debt.id, balanceCents: 760_000, date: '2026-11-30' })
  s.debts.pay({ debtId: debt.id, accountId: null, amountCents: 60_000, date: '2026-12-10', notes: 'pago pelo pai' })

  const cdb = s.investments.create({ name: 'CDB', type: 'cdb', applicationDate: '2026-06-01', initialAmountCents: 500_000 })
  s.investments.addTransaction({ investmentId: cdb.id, kind: 'aplicacao', accountId: nubank.id, amountCents: 10_000, date: '2026-12-01' })
  s.investments.setValuation({ investmentId: cdb.id, date: '2026-12-01', valueCents: 523_040 })
  s.investments.addTransaction({ investmentId: cdb.id, kind: 'resgate', accountId: nubank.id, amountCents: 5_000, date: '2026-12-01' })
  return { s, nubank, carteira, vr }
}

/** Valores de todas as abas de dados de uma planilha. */
async function contents(buffer: Buffer): Promise<Record<string, unknown[][]>> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buffer as unknown as ArrayBuffer)
  const out: Record<string, unknown[][]> = {}
  for (const def of SHEETS) {
    const ws = wb.getWorksheet(def.name)!
    const rows: unknown[][] = []
    for (let r = FIRST_DATA_ROW; r <= ws.rowCount; r++) {
      const vals = def.columns.map((_, i) => ws.getRow(r).getCell(i + 1).value ?? null)
      if (vals.some((v) => v != null)) rows.push(vals)
    }
    out[def.name] = rows
  }
  return out
}

describe('Importação: ida e volta', () => {
  it('exportar → importar num app vazio → exportar de novo dá a mesma planilha', async () => {
    const { s } = populated()
    const first = await s.spreadsheet.export()

    const fresh = setup()
    const analysis = await fresh.spreadsheet.analyze(first, 'dados.xlsx')
    expect(analysis.problems).toEqual([])
    expect(analysis.duplicates).toEqual([])
    expect(analysis.canImport).toBe(true)
    fresh.spreadsheet.import({ token: analysis.token })

    const second = await fresh.spreadsheet.export()
    expect(await contents(second)).toEqual(await contents(first))

    // Saldos e patrimônio iguais.
    expect(fresh.accounts.list().map((a) => [a.name, a.balanceCents, a.archived])).toEqual(
      s.accounts.list().map((a) => [a.name, a.balanceCents, a.archived])
    )
    expect(fresh.patrimony.current()).toEqual(s.patrimony.current())
    expect(fresh.debts.list().map((x) => [x.currentBalanceCents, x.paidInstallments, x.status])).toEqual(
      s.debts.list().map((x) => [x.currentBalanceCents, x.paidInstallments, x.status])
    )
  })

  it('importar de novo a mesma planilha não duplica nada', async () => {
    const { s } = populated()
    const buf = await s.spreadsheet.export()
    const before = await contents(buf)
    const analysis = await s.spreadsheet.analyze(buf, 'dados.xlsx')
    expect(analysis.problems).toEqual([])
    expect(analysis.totalCreated).toBe(0)
    expect(analysis.duplicates.length).toBeGreaterThan(10)
    s.spreadsheet.import({ token: analysis.token })
    expect(await contents(await s.spreadsheet.export())).toEqual(before)
  })
})

describe('Importação: modelo preenchido por uma pessoa nova', () => {
  it('modelo sem nada além dos exemplos não importa nada', async () => {
    const s = setup()
    const a = await s.spreadsheet.analyze(await s.spreadsheet.template(), 'modelo.xlsx')
    expect(a.problems).toEqual([])
    expect(a.totalCreated).toBe(0)
    expect(a.canImport).toBe(false)
    expect(a.sheets.find((x) => x.sheet === 'Categorias')).toMatchObject({ reused: 33, created: 0 })
  })

  it('importa cada tipo de registro pelas regras do app', async () => {
    const s = setup()
    const buf = await sheetFrom(s, {
      contas: [
        ['Nubank', 'Conta digital', '1.250,00', '01/12/2026'],
        ['Carteira', 'Dinheiro físico', 50, d('2026-12-01')],
        ['VR', 'Vale-refeição', 0, d('2026-12-01'), 'Alelo', null, 600, 5]
      ],
      cartoes: [['Roxinho', 5000, 3, 10]],
      categorias: [['Academia', 'Despesa', 'Não', '#ec4899', 'dumbbell'], ['Bicos', 'receita']],
      lancamentos: [
        [d('2026-12-05'), 'Despesa', 'Feira', 'R$ 45,90', 'mercado', 'nubank', 'Pago/recebido', null, 'Pix', 'Sacolão'],
        ['06/12/2026', 'Receita', 'Freela', 300, 'Bicos', 'Nubank', 'Pago'],
        [d('2026-12-07'), 'Despesa', 'Luz', 120, 'Energia elétrica', null, 'Pendente', d('2026-12-20')],
        [d('2026-12-05'), 'Crédito de VA/VR', 'Crédito VR', 600, null, 'VR', 'Pago/recebido'],
        [d('2026-12-06'), 'Despesa', 'Almoço', 35, 'Restaurantes', 'VR', 'Pago/recebido'],
        [d('2026-12-08'), 'Ajuste de saldo', 'Conferência', -10, null, 'Carteira', 'Pago/recebido'],
        [d('2026-12-09'), 'Despesa', 'Treino', 99.9, 'Academia', 'Carteira', 'Pendente']
      ],
      compras: [[d('2026-12-05'), 'Roxinho', 'Notebook', 3000, 10, null, 'Tecnologia']],
      transferencias: [[d('2026-12-06'), 'Nubank', 'Carteira', 200, 'Saque do mês']],
      pagamentosFatura: [[d('2026-12-08'), 'Roxinho', '01/2027', 'Nubank', 300]],
      dividas: [['Empréstimo', 12000, 8000, d('2026-12-01'), d('2026-01-15'), 'Banco X', '1,99', null, 24, 600, 8]],
      pagamentosDivida: [[d('2026-12-10'), 'Empréstimo', 600, 450, 'Nubank']],
      investimentos: [['Reserva', 'CDB', d('2026-06-01')]],
      movInvestimentos: [
        [d('2026-06-01'), 'Reserva', 'Aplicação', 5000, null, 'Já estava investido'],
        [d('2026-12-02'), 'Reserva', 'Aplicação', 100, 'Nubank']
      ],
      valoresInvestimentos: [[d('2026-12-01'), 'Reserva', 5230.4]]
    })

    const a = await s.spreadsheet.analyze(buf, 'meus-dados.xlsx')
    expect(a.problems).toEqual([])
    expect(a.canImport).toBe(true)
    expect(a.totalCreated).toBe(3 + 1 + 2 + 7 + 1 + 1 + 1 + 1 + 1 + 1 + 2 + 1)
    // Análise não grava nada.
    expect(s.accounts.list()).toHaveLength(0)

    s.spreadsheet.import({ token: a.token })
    const acc = Object.fromEntries(s.accounts.list().map((x) => [x.name, x]))
    // 1250 − 45,90 + 300 − 200 − 300 − 600 − 100
    expect(acc.Nubank!.balanceCents).toBe(30_410)
    // 50 + 200 − 10 (o treino está pendente)
    expect(acc.Carteira!.balanceCents).toBe(24_000)
    expect(acc.VR!.balanceCents).toBe(56_500)
    expect(acc.VR!.monthlyCreditCents).toBe(60_000)

    const c = s.cards.list()[0]!
    const purchases = s.cards.listPurchases(c.id)
    expect(purchases).toHaveLength(1)
    expect(s.cards.listInvoices(c.id).reduce((t, i) => t + i.installmentCount, 0)).toBe(10)
    expect(c.committedCents).toBe(300_000 - 30_000)

    const debt = s.debts.list()[0]!
    expect(debt).toMatchObject({ monthlyInterestBp: 199, currentBalanceCents: 755_000, paidInstallments: 9 })
    const inv = s.investments.list()[0]!
    expect(inv.currentValueCents).toBe(533_040)
    expect(s.categories.list().find((x) => x.name === 'Bicos')).toMatchObject({ kind: 'receita', icon: 'tag' })
  })

  it('a ordem das linhas não importa: só o saldo final de dinheiro físico precisa fechar', async () => {
    const s = setup()
    const buf = await sheetFrom(s, {
      contas: [['Nubank', 'Conta digital', 1000, d('2026-12-01')], ['Carteira', 'Dinheiro físico', 0, d('2026-12-01')]],
      // A despesa em dinheiro vem antes do saque na planilha (e até na data).
      lancamentos: [[d('2026-12-02'), 'Despesa', 'Pastel', 15, 'Lanchonete', 'Carteira', 'Pago/recebido']],
      transferencias: [[d('2026-12-03'), 'Nubank', 'Carteira', 50]]
    })
    const a = await s.spreadsheet.analyze(buf, 'x.xlsx')
    expect(a.problems).toEqual([])
    s.spreadsheet.import({ token: a.token })
    expect(s.accounts.list().find((x) => x.name === 'Carteira')!.balanceCents).toBe(3_500)
  })

  it('aproveita contas, cartões e categorias que já existem (sem diferenciar maiúsculas e acentos)', async () => {
    const s = setup()
    s.accounts.create(account({ name: 'Poupança Caixa', type: 'poupanca' }))
    const buf = await sheetFrom(s, {
      contas: [['POUPANCA caixa', 'Conta poupança', 999, d('2026-12-01')]],
      lancamentos: [[d('2026-12-05'), 'Despesa', 'Pão', 10, 'PADARIA', 'poupança caixa', 'Pago/recebido']]
    })
    const a = await s.spreadsheet.analyze(buf, 'x.xlsx')
    expect(a.problems).toEqual([])
    expect(a.sheets.find((x) => x.sheet === 'Contas')).toMatchObject({ reused: 1, created: 0 })
    s.spreadsheet.import({ token: a.token })
    expect(s.accounts.list()).toHaveLength(1)
    expect(s.accounts.list()[0]!.balanceCents).toBe(-1_000)
  })
})

describe('Importação: erros com aba, linha, coluna e motivo', () => {
  async function problemsOf(fill: Fill) {
    const s = setup()
    const a = await s.spreadsheet.analyze(await sheetFrom(s, fill), 'x.xlsx')
    return { s, a, problems: a.problems.map((p) => `${p.sheet}|${p.row}|${p.column ?? ''}|${p.message}`) }
  }

  it('coluna obrigatória vazia, data e valor inválidos, opção fora da lista', async () => {
    const { a, problems } = await problemsOf({
      contas: [
        [null, 'Conta digital', 10, d('2026-12-01')],
        ['Banco', 'Conta mágica', 10, '31/02/2026'],
        ['Banco 2', 'Conta digital', 'dez reais', d('2026-12-01')]
      ]
    })
    expect(problems).toEqual([
      'Contas|3|Nome|Preencha esta coluna (obrigatória).',
      expect.stringMatching(/^Contas\|4\|Tipo\|"Conta mágica" não é uma opção válida/),
      'Contas|4|Data do saldo|"31/02/2026" não é uma data válida. Use DD/MM/AAAA.',
      'Contas|5|Saldo inicial|"dez reais" não é um valor. Use números, ex.: 1.234,56.'
    ])
    expect(a.canImport).toBe(false)
    expect(a.canImportValidOnly).toBe(false)
  })

  it('referência a conta, cartão ou categoria que não existe', async () => {
    const { problems } = await problemsOf({
      contas: [['Nubank', 'Conta digital', 100, d('2026-12-01')]],
      lancamentos: [
        [d('2026-12-05'), 'Despesa', 'Feira', 45.9, 'Mercado', 'Inter', 'Pago/recebido'],
        [d('2026-12-05'), 'Despesa', 'Feira', 45.9, 'Salário', 'Nubank', 'Pago/recebido'],
        [d('2026-12-05'), 'Despesa', 'Feira', 45.9, 'Bruxaria', 'Nubank', 'Pago/recebido']
      ],
      compras: [[d('2026-12-05'), 'Black', 'TV', 900, 3, null, 'Tecnologia']]
    })
    expect(problems).toEqual([
      'Compras no cartão|3|Cartão|O cartão "Black" não existe na aba Cartões nem no app.',
      'Lançamentos|3|Conta|A conta "Inter" não existe na aba Contas nem no app.',
      'Lançamentos|4|Categoria|A categoria "Salário" é de receitas; escolha uma categoria de despesa.',
      'Lançamentos|5|Categoria|A categoria "Bruxaria" não existe na aba Categorias nem no app.'
    ])
  })

  it('linha que depende de um cadastro com erro aponta para o erro de origem', async () => {
    const { problems } = await problemsOf({
      contas: [['Nubank', 'Conta digital', 100, 'ontem']],
      lancamentos: [[d('2026-12-05'), 'Despesa', 'Feira', 45.9, 'Mercado', 'Nubank', 'Pago/recebido']]
    })
    expect(problems).toContain('Lançamentos|3|Conta|A conta "Nubank" está com erro na aba Contas (linha 3); corrija lá primeiro.')
  })

  it('regras de negócio do app viram erro da linha', async () => {
    const { problems } = await problemsOf({
      contas: [['Nubank', 'Conta digital', 100, d('2026-12-01')], ['VR', 'Vale-refeição', 0, d('2026-12-01')], ['Nubank', 'Conta digital', 0, d('2026-12-01')]],
      lancamentos: [
        [d('2026-11-05'), 'Despesa', 'Antes do saldo', 10, 'Mercado', 'Nubank', 'Pago/recebido'],
        [d('2026-12-05'), 'Receita', 'Salário no VR', 10, 'Salário', 'VR', 'Pago/recebido'],
        [d('2026-12-05'), 'Despesa', 'Negativa', -10, 'Mercado', 'Nubank', 'Pago/recebido'],
        [d('2026-12-05'), 'Despesa', 'Sem categoria', 10, null, 'Nubank', 'Pago/recebido']
      ]
    })
    expect(problems).toEqual([
      'Contas|5|Nome|Nome repetido (já está na linha 3); use nomes diferentes.',
      'Lançamentos|3||A data 05/11/2026 é anterior à data do saldo inicial de "Nubank" (01/12/2026).',
      expect.stringMatching(/^Lançamentos\|4\|\|Receitas não podem ser lançadas em VA\/VR/),
      'Lançamentos|5|Valor|Use valor positivo; só o "Ajuste de saldo" pode ser negativo.',
      'Lançamentos|6|Categoria|Informe a categoria da despesa.'
    ])
  })

  it('saldo final negativo em dinheiro físico bloqueia a importação', async () => {
    const { a, problems } = await problemsOf({
      contas: [['Carteira', 'Dinheiro físico', 10, d('2026-12-01')]],
      lancamentos: [[d('2026-12-05'), 'Despesa', 'Pastel', 15, 'Lanchonete', 'Carteira', 'Pago/recebido']]
    })
    expect(problems).toEqual([expect.stringMatching(/^Contas\|3\|Saldo inicial\|O saldo final de "Carteira" ficaria -R\$\s5,00/)])
    expect(a.problems[0]!.blocking).toBe(true)
    expect(a.canImportValidOnly).toBe(false)
  })

  it('aba sem as colunas obrigatórias', async () => {
    const s = setup()
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load((await s.spreadsheet.template()) as unknown as ArrayBuffer)
    wb.getWorksheet('Contas')!.getCell('C2').value = 'Dinheiro'
    const a = await s.spreadsheet.analyze(Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer), 'x.xlsx')
    expect(a.problems).toEqual([
      expect.objectContaining({ sheet: 'Contas', row: 2, message: expect.stringContaining('Faltam as colunas obrigatórias: Saldo inicial'), blocking: true })
    ])
  })
})

describe('Importação: só as linhas válidas', () => {
  it('importa o que está certo e deixa de fora as linhas com erro e as que dependem delas', async () => {
    const s = setup()
    const buf = await sheetFrom(s, {
      contas: [['Nubank', 'Conta digital', 100, d('2026-12-01')], ['Inter', 'Conta digital', 'abc', d('2026-12-01')]],
      lancamentos: [
        [d('2026-12-05'), 'Despesa', 'Feira', 45.9, 'Mercado', 'Nubank', 'Pago/recebido'],
        [d('2026-12-05'), 'Despesa', 'Cinema', 30, 'Lazer', 'Inter', 'Pago/recebido']
      ]
    })
    const a = await s.spreadsheet.analyze(buf, 'x.xlsx')
    expect(a.canImport).toBe(false)
    expect(a.canImportValidOnly).toBe(true)
    expect(() => s.spreadsheet.import({ token: a.token })).toThrow(/Corrija os erros/)

    const b = await s.spreadsheet.analyze(buf, 'x.xlsx')
    s.spreadsheet.import({ token: b.token, onlyValid: true })
    expect(s.accounts.list().map((x) => x.name)).toEqual(['Nubank'])
    expect(s.movements.list({}).map((m) => ('description' in m ? m.description : null))).toEqual(['Feira'])
  })
})

describe('Importação: duplicados', () => {
  it('lançamento igual a um já existente fica de fora, a menos que seja marcado', async () => {
    const s = setup()
    const nu = s.accounts.create(account())
    s.transactions.create(expense(s.categoryId('Mercado'), nu.id, { description: 'Feira', amountCents: 4_590 }))
    const buf = await sheetFrom(s, {
      lancamentos: [
        [d('2026-12-05'), 'Despesa', 'feira', 45.9, 'Mercado', 'Nubank', 'Pago/recebido'],
        [d('2026-12-05'), 'Despesa', 'Feira', 45.9, 'Mercado', 'Nubank', 'Pago/recebido'],
        [d('2026-12-06'), 'Despesa', 'Feira', 45.9, 'Mercado', 'Nubank', 'Pago/recebido']
      ]
    })
    const a = await s.spreadsheet.analyze(buf, 'x.xlsx')
    expect(a.duplicates).toEqual([{ id: 'lancamentos:3', sheet: 'Lançamentos', row: 3, description: expect.stringContaining('05/12/2026 · feira') }])
    expect(a.totalCreated).toBe(2)
    s.spreadsheet.import({ token: a.token })
    expect(s.movements.list({})).toHaveLength(3)

    const b = await s.spreadsheet.analyze(buf, 'x.xlsx')
    expect(b.duplicates).toHaveLength(3)
    s.spreadsheet.import({ token: b.token, includeDuplicates: ['lancamentos:4'] })
    expect(s.movements.list({})).toHaveLength(4)
  })
})

describe('Importação: transação única e token', () => {
  it('falha no meio da gravação desfaz tudo', async () => {
    const s = setup()
    const buf = await sheetFrom(s, {
      contas: [['Nubank', 'Conta digital', 100, d('2026-12-01')]],
      lancamentos: [[d('2026-12-05'), 'Despesa', 'Feira', 45.9, 'Mercado', 'Nubank', 'Pago/recebido']],
      transferencias: [],
      cartoes: [['Roxinho', 5000, 3, 10]]
    })
    const a = await s.spreadsheet.analyze(buf, 'x.xlsx')
    expect(a.canImport).toBe(true)
    const spy = vi.spyOn(s.transactions, 'create').mockImplementation(() => {
      throw new Error('disco cheio')
    })
    expect(() => s.spreadsheet.import({ token: a.token })).toThrow('disco cheio')
    spy.mockRestore()
    expect(s.accounts.list()).toHaveLength(0)
    expect(s.cards.list()).toHaveLength(0)
  })

  it('incluir um duplicado que gera erro novo cancela tudo', async () => {
    const s = setup()
    const cash = s.accounts.create(account({ name: 'Carteira', type: 'dinheiro', institution: null, initialBalanceCents: 1_000 }))
    s.transactions.create(expense(s.categoryId('Lanchonete'), cash.id, { description: 'Pastel', amountCents: 800 }))
    const buf = await sheetFrom(s, {
      contas: [['Nova', 'Conta digital', 0, d('2026-12-01')]],
      lancamentos: [[d('2026-12-05'), 'Despesa', 'Pastel', 8, 'Lanchonete', 'Carteira', 'Pago/recebido']]
    })
    const a = await s.spreadsheet.analyze(buf, 'x.xlsx')
    expect(a.duplicates).toHaveLength(1)
    expect(() => s.spreadsheet.import({ token: a.token, includeDuplicates: ['lancamentos:3'] })).toThrow(/nada foi gravado/)
    expect(s.accounts.list().map((x) => x.name)).toEqual(['Carteira'])
  })

  it('token inválido, usado ou de antes de uma mudança no app é recusado', async () => {
    const s = setup()
    const buf = await sheetFrom(s, { contas: [['Nubank', 'Conta digital', 100, d('2026-12-01')]] })
    expect(() => s.spreadsheet.import({ token: crypto.randomUUID() })).toThrow(/não vale mais/)
    expect(() => s.spreadsheet.import({ token: 'abc' })).toThrow()

    const a = await s.spreadsheet.analyze(buf, 'x.xlsx')
    s.accounts.create(account({ name: 'Outra' }))
    expect(() => s.spreadsheet.import({ token: a.token })).toThrow(/mudaram depois da análise/)
    expect(() => s.spreadsheet.import({ token: a.token })).toThrow(/não vale mais/)

    const b = await s.spreadsheet.analyze(buf, 'x.xlsx')
    s.spreadsheet.import({ token: b.token })
    expect(() => s.spreadsheet.import({ token: b.token })).toThrow(/não vale mais/)
    expect(s.accounts.list()).toHaveLength(2)
  })
})

describe('Importação: arquivos inválidos ou maliciosos', () => {
  it('recusa o que não é .xlsx, arquivo vazio e arquivo gigante', async () => {
    const s = setup()
    await expect(s.spreadsheet.analyze(Buffer.from('nome;valor\nfeira;10'), 'x.csv')).rejects.toThrow(/não é uma planilha .xlsx/)
    await expect(s.spreadsheet.analyze(Buffer.alloc(0), 'x.xlsx')).rejects.toThrow(/vazio/)
    const big = Buffer.alloc(11 * 1024 * 1024)
    big.write('PK\u0003\u0004', 0, 'latin1')
    await expect(s.spreadsheet.analyze(big, 'x.xlsx')).rejects.toThrow(/10 MB/)
    const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0])
    await expect(s.spreadsheet.analyze(ole, 'x.xls')).rejects.toThrow(/senha ou é do formato antigo/)
  })

  it('recusa planilha com macros e zip sem planilha', async () => {
    const s = setup()
    const zip = await JSZip.loadAsync(await s.spreadsheet.template())
    zip.file('xl/vbaProject.bin', 'macro')
    await expect(s.spreadsheet.analyze(await zip.generateAsync({ type: 'nodebuffer' }), 'x.xlsx')).rejects.toThrow(/macros/)

    const other = new JSZip()
    other.file('word/document.xml', '<w/>')
    await expect(s.spreadsheet.analyze(await other.generateAsync({ type: 'nodebuffer' }), 'x.docx')).rejects.toThrow(/não é uma planilha/)
  })

  it('recusa "bomba de zip" sem descompactar', async () => {
    const s = setup()
    const zip = await JSZip.loadAsync(await s.spreadsheet.template())
    zip.file('xl/media/zeros.bin', Buffer.alloc(210 * 1024 * 1024))
    const bomb = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
    expect(bomb.byteLength).toBeLessThan(10 * 1024 * 1024)
    await expect(s.spreadsheet.analyze(bomb, 'x.xlsx')).rejects.toThrow(/grande demais/)
  }, 30_000)

  it('fórmulas nunca são avaliadas: vale o resultado guardado; sem resultado é erro', async () => {
    const s = setup()
    const buf = await sheetFrom(s, {
      contas: [
        ['Nubank', 'Conta digital', { formula: '1000+250', result: 1250 }, d('2026-12-01')],
        ['Inter', 'Conta digital', { formula: 'WEBSERVICE("http://exemplo.invalid")' }, d('2026-12-01')]
      ]
    })
    const a = await s.spreadsheet.analyze(buf, 'x.xlsx')
    expect(a.problems.map((p) => `${p.row}|${p.column}|${p.message}`)).toEqual([
      '4|Saldo inicial|A fórmula não tem valor calculado; abra no Excel e salve de novo.'
    ])
    s.spreadsheet.import({ token: a.token, onlyValid: true })
    expect(s.accounts.list().map((x) => [x.name, x.balanceCents])).toEqual([['Nubank', 125_000]])
  })

  it('arquivo sem nenhuma aba do modelo', async () => {
    const s = setup()
    const wb = new ExcelJS.Workbook()
    wb.addWorksheet('Planilha1').getCell('A1').value = 'oi'
    const a = await s.spreadsheet.analyze(Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer), 'x.xlsx')
    expect(a.problems).toEqual([expect.objectContaining({ sheet: 'Arquivo', blocking: true, message: expect.stringContaining('Planilha1') })])
    expect(a.canImport).toBe(false)
  })

  it('para de ler acima do limite de linhas', async () => {
    const s = setup()
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet(SHEET_BY_KEY.transferencias.name)
    ws.getRow(2).values = ['Data *', 'De (conta) *', 'Para (conta) *', 'Valor *']
    for (let r = 3; r < 3 + 50_002; r++) ws.getRow(r).values = [d('2026-12-01'), 'A', 'B', 1]
    const buf = Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer)
    await expect(s.spreadsheet.analyze(buf, 'x.xlsx')).rejects.toThrow(/50\.000 linhas/)
  }, 60_000)
})

describe('Importação: parcelas já pagas no cartão', () => {
  it('importa a compra lançando só as parcelas restantes', async () => {
    const s = setup()
    const c = s.cards.create(card())
    const buf = await sheetFrom(s, {
      compras: [[d('2026-08-20'), 'Roxinho', 'TV', 1000, 10, 4, 'Tecnologia']]
    })
    const a = await s.spreadsheet.analyze(buf, 'x.xlsx')
    expect(a.problems).toEqual([])
    s.spreadsheet.import({ token: a.token })
    expect(s.cards.listPurchases(c.id)[0]).toMatchObject({ paidInstallmentsBefore: 4, remainingInstallments: 6, remainingCents: 60_000 })
    expect(s.cards.listInvoices(c.id).map((i) => i.referenceMonth)[0]).toBe('2027-01')
  })

  it('parcelas já pagas iguais ou maiores que o total viram erro da linha', async () => {
    const s = setup()
    s.cards.create(card())
    const a = await s.spreadsheet.analyze(
      await sheetFrom(s, {
        compras: [
          [d('2026-08-20'), 'Roxinho', 'TV', 1000, 10, 10, 'Tecnologia'],
          [d('2026-08-20'), 'Roxinho', 'Sofá', 1000, 10, 80, 'Casa']
        ]
      }),
      'x.xlsx'
    )
    const problems = a.problems.map((p) => `${p.sheet}|${p.row}|${p.column}|${p.message}`)
    expect(problems).toContain('Compras no cartão|3|Parcelas já pagas|As parcelas já pagas devem ser menos que o total de parcelas.')
    expect(problems).toContain('Compras no cartão|4|Parcelas já pagas|Use um número de 0 a 71.')
  })
})
