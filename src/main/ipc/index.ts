
import { settingsUpdateSchema, type Settings } from '@shared/schemas/settings'
import { idInputSchema } from '@shared/schemas/common'
import { DomainError } from '@shared/errors'
import type { SpreadsheetSaveResult } from '@shared/schemas/spreadsheet'
import {
  accountAdjustSchema,
  accountArchiveSchema,
  accountInputSchema,
  accountUpdateSchema,
  benefitCreditSchema,
  benefitCreditUpdateSchema,
  categoryInputSchema,
  categoryUpdateSchema,
  movementFilterSchema,
  periodSchema,
  settleSchema,
  transactionInputSchema,
  transactionUpdateSchema,
  transferInputSchema,
  transferUpdateSchema
} from '@shared/schemas/finance'
import {
  cardArchiveSchema,
  cardIdSchema,
  cardInputSchema,
  cardUpdateSchema,
  invoiceIdSchema,
  invoiceCreditSchema,
  invoicePaymentSchema,
  purchaseInputSchema,
  purchaseUpdateSchema
} from '@shared/schemas/cards'
import {
  debtBalanceSchema,
  debtIdSchema,
  debtInputSchema,
  debtPaymentSchema,
  debtUpdateSchema
} from '@shared/schemas/debts'
import {
  investmentArchiveSchema,
  investmentCreateSchema,
  investmentIdSchema,
  investmentTxSchema,
  investmentUpdateSchema,
  valuationSchema
} from '@shared/schemas/investments'
import { spreadsheetImportSchema } from '@shared/schemas/spreadsheet'
import { categoryRuleUpdateSchema, statementImportSchema, statementPasswordSchema, statementTargetSchema } from '@shared/schemas/statement'
import { profileNameSchema } from '@shared/schemas/profile'
import { budgetInputSchema, budgetMonthSchema, reportRangeSchema } from '@shared/schemas/planning'
import { z } from 'zod'
import type { Services } from '../services'
import type { PhotoProcessor } from '../services/profileService'
import type { PdfTextReader } from '../statements/document'
import { StatementSession } from '../statements/session'
import { handle, handleAsync, noInput } from './register'

/**
 * Diálogos de arquivo do sistema (implementados em main/index.ts com o dialog do Electron).
 * O caminho escolhido fica só no processo principal; a interface recebe no máximo o nome.
 */
export interface FileDialogs {
  /** Pergunta onde salvar e grava; devolve o nome do arquivo ou null se cancelou. */
  save(defaultName: string, content: () => Promise<Uint8Array>): Promise<string | null>
  /** Pergunta qual .xlsx abrir e lê; null se cancelou. */
  open(): Promise<{ fileName: string; content: Uint8Array } | null>
  /** Pergunta qual extrato ou fatura abrir e lê; null se cancelou. */
  openStatement(): Promise<{ fileName: string; content: Uint8Array } | null>
  /** Pergunta qual imagem usar como foto de perfil e lê; null se cancelou. */
  openImage(): Promise<Uint8Array | null>
}

export interface IpcHooks {
  onSettingsChanged?: (settings: Settings) => void
  files?: FileDialogs
  /** Reduz a foto de perfil (nativeImage no app; falso nos testes). */
  processPhoto?: PhotoProcessor
  /** Lê o texto do PDF numa janela isolada (falso nos testes). */
  readPdf?: PdfTextReader
}

/**
 * Cada canal valida a entrada aqui (formato) e novamente no serviço (regras).
 * Os serviços recebem os dados brutos validados e aplicam as regras de negócio.
 */
export function registerIpcHandlers(services: Services, hooks: IpcHooks = {}): void {
  const s = services

  handle('app:info', noInput, () => s.appInfo())
  handle('settings:get', noInput, () => s.settings.get())
  handle('settings:update', settingsUpdateSchema, (input) => {
    const updated = s.settings.update(input)
    hooks.onSettingsChanged?.(updated)
    return updated
  })

  // Contas e Carteiras
  handle('accounts:list', noInput, () => s.accounts.list())
  handle('accounts:summary', noInput, () => s.accounts.summary())
  handle('accounts:create', accountInputSchema, (input) => s.accounts.create(input))
  handle('accounts:update', accountUpdateSchema, ({ id, data }) => s.accounts.update(id, data))
  handle('accounts:archive', accountArchiveSchema, ({ id, archived }) => s.accounts.setArchived(id, archived))
  handle('accounts:delete', idInputSchema, ({ id }) => s.accounts.delete(id))
  handle('accounts:adjust', accountAdjustSchema, (input) => s.accounts.adjust(input))

  // Categorias
  handle('categories:list', noInput, () => s.categories.list())
  handle('categories:spending', periodSchema, (input) => s.categories.spending(input))
  handle('categories:create', categoryInputSchema, (input) => s.categories.create(input))
  handle('categories:update', categoryUpdateSchema, ({ id, data }) => s.categories.update(id, data))
  handle('categories:delete', idInputSchema, ({ id }) => s.categories.delete(id))

  // Histórico
  handle('movements:list', movementFilterSchema, (f) => s.movements.list(f))
  handle('movements:summary', movementFilterSchema, (f) => s.movements.summary(f))

  // Receitas e despesas
  handle('transactions:create', transactionInputSchema, (input) => ({ id: s.transactions.create(input) }))
  handle('transactions:update', transactionUpdateSchema, ({ id, data }) => s.transactions.update(id, data))
  handle('transactions:delete', idInputSchema, ({ id }) => s.transactions.delete(id))
  handle('transactions:settle', settleSchema, (input) => s.transactions.settle(input))

  // Benefícios
  handle('benefits:status', noInput, () => s.benefits.status())
  handle('benefits:credit', benefitCreditSchema, (input) => ({ id: s.transactions.createBenefitCredit(input) }))
  handle('benefits:updateCredit', benefitCreditUpdateSchema, ({ id, data }) => s.transactions.updateBenefitCredit(id, data))

  // Transferências
  handle('transfers:create', transferInputSchema, (input) => ({ id: s.transfers.create(input) }))
  handle('transfers:update', transferUpdateSchema, ({ id, data }) => s.transfers.update(id, data))
  handle('transfers:delete', idInputSchema, ({ id }) => s.transfers.delete(id))

  // Cartões de crédito
  handle('cards:list', noInput, () => s.cards.list())
  handle('cards:create', cardInputSchema, (input) => s.cards.create(input))
  handle('cards:update', cardUpdateSchema, ({ id, data }) => s.cards.update(id, data))
  handle('cards:archive', cardArchiveSchema, ({ id, archived }) => s.cards.setArchived(id, archived))
  handle('cards:delete', idInputSchema, ({ id }) => s.cards.delete(id))
  handle('cards:purchases', cardIdSchema, ({ cardId }) => s.cards.listPurchases(cardId))
  handle('cards:invoices', cardIdSchema, ({ cardId }) => s.cards.listInvoices(cardId))
  handle('cards:invoice', invoiceIdSchema, ({ invoiceId }) => s.cards.invoiceDetail(invoiceId))
  handle('purchases:create', purchaseInputSchema, (input) => ({ id: s.cards.createPurchase(input) }))
  handle('purchases:update', purchaseUpdateSchema, ({ id, data }) => s.cards.updatePurchase(id, data))
  handle('purchases:delete', idInputSchema, ({ id }) => s.cards.deletePurchase(id))
  handle('invoices:pay', invoicePaymentSchema, (input) => ({ id: s.cards.payInvoice(input) }))
  handle('invoices:deletePayment', idInputSchema, ({ id }) => s.cards.deletePayment(id))
  handle('invoices:createCredit', invoiceCreditSchema, (input) => s.cards.createCredit(input))
  handle('invoices:deleteCredit', idInputSchema, ({ id }) => s.cards.deleteCredit(id))

  // Dívidas
  handle('debts:list', noInput, () => s.debts.list())
  handle('debts:summary', noInput, () => s.debts.summary(s.cards.totalOpenCents()))
  handle('debts:create', debtInputSchema, (input) => s.debts.create(input))
  handle('debts:update', debtUpdateSchema, ({ id, data }) => s.debts.update(id, data))
  handle('debts:setBalance', debtBalanceSchema, (input) => s.debts.setBalance(input))
  handle('debts:delete', idInputSchema, ({ id }) => s.debts.delete(id))
  handle('debts:payments', debtIdSchema, ({ debtId }) => s.debts.payments(debtId))
  handle('debts:pay', debtPaymentSchema, (input) => ({ id: s.debts.pay(input) }))
  handle('debts:deletePayment', idInputSchema, ({ id }) => s.debts.deletePayment(id))

  // Investimentos
  handle('investments:list', noInput, () => s.investments.list())
  handle('investments:summary', noInput, () => s.investments.summary())
  handle('investments:detail', investmentIdSchema, ({ investmentId }) => s.investments.detail(investmentId))
  handle('investments:create', investmentCreateSchema, (input) => s.investments.create(input))
  handle('investments:update', investmentUpdateSchema, ({ id, data }) => s.investments.update(id, data))
  handle('investments:archive', investmentArchiveSchema, ({ id, archived }) => s.investments.setArchived(id, archived))
  handle('investments:delete', idInputSchema, ({ id }) => s.investments.delete(id))
  handle('investments:addTransaction', investmentTxSchema, (input) => ({ id: s.investments.addTransaction(input) }))
  handle('investments:deleteTransaction', idInputSchema, ({ id }) => s.investments.deleteTransaction(id))
  handle('investments:setValuation', valuationSchema, (input) => s.investments.setValuation(input))
  handle('investments:deleteValuation', idInputSchema, ({ id }) => s.investments.deleteValuation(id))

  // Patrimônio
  handle('patrimony:current', noInput, () => s.patrimony.current())
  handle('patrimony:history', z.object({ months: z.number().int().min(1).max(60) }).strict(), ({ months }) => s.patrimony.history(months))

  handle('budget:get', budgetMonthSchema, ({ month }) => s.planning.get(month))
  handle('budget:save', budgetInputSchema, (input) => s.planning.save(input))
  handle('budget:delete', budgetMonthSchema, ({ month }) => s.planning.delete(month))
  handle('budget:copyPrevious', budgetMonthSchema, ({ month }) => s.planning.copyPrevious(month))
  handle('dashboard:get', budgetMonthSchema, ({ month }) => s.reports.dashboard(month))
  handle('reports:get', reportRangeSchema, (input) => s.reports.report(input))

  // Planilha Excel (só arquivos locais escolhidos pelo usuário)
  const files = hooks.files
  const requireFiles = (): FileDialogs => {
    if (!files) throw new DomainError('Diálogo de arquivos indisponível.')
    return files
  }
  // Um diálogo por vez (planilha, extrato ou foto): evita duas janelas de arquivo abertas.
  let busy = false
  const exclusive = async <T>(fn: () => Promise<T>): Promise<T> => {
    if (busy) throw new DomainError('Já existe uma janela de arquivo aberta. Termine ou cancele ela primeiro.')
    busy = true
    try {
      return await fn()
    } finally {
      busy = false
    }
  }
  const saved = (fileName: string | null): SpreadsheetSaveResult => (fileName ? { saved: true, fileName } : { saved: false })

  handleAsync('spreadsheet:template', noInput, () =>
    exclusive(async () => saved(await requireFiles().save('Modelo-Controle-Financeiro.xlsx', () => s.spreadsheet.template())))
  )
  handleAsync('spreadsheet:export', noInput, () =>
    exclusive(async () =>
      saved(await requireFiles().save(`Controle-Financeiro-${s.today()}.xlsx`, () => s.spreadsheet.export()))
    )
  )
  handleAsync('spreadsheet:analyze', noInput, () =>
    exclusive(async () => {
      const file = await requireFiles().open()
      if (!file) return null
      return s.spreadsheet.analyze(file.content, file.fileName)
    })
  )
  handle('spreadsheet:import', spreadsheetImportSchema, (input) => s.spreadsheet.import(input))
  handle('spreadsheet:cancel', noInput, () => s.spreadsheet.cancelImport())

  // Extrato da conta e fatura do cartão (só arquivos locais escolhidos pelo usuário)
  const statement = new StatementSession(s.statements, async (bytes, password) => {
    if (!hooks.readPdf) throw new DomainError('Leitura de PDF indisponível.')
    return hooks.readPdf(bytes, password)
  })
  handleAsync('statements:open', noInput, () =>
    exclusive(async () => {
      const file = await requireFiles().openStatement()
      return file && statement.open(file)
    })
  )
  handleAsync('statements:unlock', statementPasswordSchema, ({ password }) => exclusive(() => statement.unlock(password)))
  handle('statements:analyze', statementTargetSchema, (input) => statement.analyze(input))
  handle('statements:import', statementImportSchema, (input) => {
    const result = s.statements.import(input)
    statement.clear()
    return result
  })
  handle('data:clearValues', noInput, () => {
    statement.clear()
    s.data.clearValues()
  })
  handle('statements:cancel', noInput, () => statement.clear())
  handle('statements:batches', noInput, () => s.statements.listBatches())
  handle('statements:undo', idInputSchema, ({ id }) => s.statements.undo(id))
  handle('categoryRules:list', noInput, () => s.categoryRules.list())
  handle('categoryRules:update', categoryRuleUpdateSchema, ({ id, categoryId }) => s.categoryRules.setCategory(id, categoryId))
  handle('categoryRules:delete', idInputSchema, ({ id }) => s.categoryRules.delete(id))

  // Perfil (opcional): nome e foto, guardados no banco
  handle('profile:get', noInput, () => s.profile.get())
  handle('profile:setName', profileNameSchema, (input) => s.profile.setName(input))
  handleAsync('profile:choosePhoto', noInput, () =>
    exclusive(async () => {
      const process = hooks.processPhoto
      if (!process) throw new DomainError('Processamento de imagem indisponível.')
      const bytes = await requireFiles().openImage()
      if (!bytes) return null
      return s.profile.setPhoto(bytes, process)
    })
  )
  handle('profile:removePhoto', noInput, () => s.profile.removePhoto())
}
