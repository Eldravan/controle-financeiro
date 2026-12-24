/**
 * Contrato de comunicação entre interface e processo principal.
 * Cada canal tem entrada e saída tipadas; o processo principal valida
 * a entrada com zod antes de chamar qualquer regra de negócio.
 */
import type { Settings, SettingsUpdate } from './schemas/settings'
import type {
  AccountAdjustInput,
  AccountInput,
  AccountView,
  AccountsSummary,
  BenefitCreditInput,
  BenefitStatus,
  CategoryInput,
  CategorySpending,
  CategoryView,
  MovementFilter,
  MovementRow,
  MovementSummary,
  Period,
  TransactionInput,
  TransferInput
} from './schemas/finance'
import type {
  CardInput,
  CardView,
  InvoiceDetail,
  InvoiceCreditInput,
  InvoicePaymentInput,
  InvoiceView,
  PurchaseInput,
  PurchaseView
} from './schemas/cards'
import type {
  InvestmentCreateInput,
  InvestmentDetail,
  InvestmentInput,
  InvestmentsSummary,
  InvestmentTxInput,
  InvestmentView,
  Patrimony,
  PatrimonyPoint,
  ValuationInput
} from './schemas/investments'
import type { BudgetInput, BudgetView, Dashboard, Report, ReportRange } from './schemas/planning'
import type { DebtInput, DebtPaymentInput, DebtPaymentView, DebtsSummary, DebtView } from './schemas/debts'
import type {
  SpreadsheetAnalysis,
  SpreadsheetImportInput,
  SpreadsheetImportResult,
  SpreadsheetSaveResult
} from './schemas/spreadsheet'
import type {
  CategoryRuleView,
  ImportBatchView,
  StatementAnalysis,
  StatementImportInput,
  StatementImportResult,
  StatementOpened,
  StatementTarget
} from './schemas/statement'
import type { Profile, ProfileNameInput } from './schemas/profile'

export interface AppInfo {
  version: string
  databasePath: string
  schemaVersion: number
}

type Id = { id: number }

export interface IpcContract {
  'app:info': { input: void; output: AppInfo }
  'settings:get': { input: void; output: Settings }
  'settings:update': { input: SettingsUpdate; output: Settings }
  'data:clearValues': { input: void; output: void }

  'accounts:list': { input: void; output: AccountView[] }
  'accounts:summary': { input: void; output: AccountsSummary }
  'accounts:create': { input: AccountInput; output: AccountView }
  'accounts:update': { input: Id & { data: AccountInput }; output: AccountView }
  'accounts:archive': { input: Id & { archived: boolean }; output: void }
  'accounts:delete': { input: Id; output: void }
  'accounts:adjust': { input: AccountAdjustInput; output: void }

  'categories:list': { input: void; output: CategoryView[] }
  'categories:spending': { input: Period; output: CategorySpending[] }
  'categories:create': { input: CategoryInput; output: CategoryView }
  'categories:update': { input: Id & { data: CategoryInput }; output: CategoryView }
  'categories:delete': { input: Id; output: void }

  'movements:list': { input: MovementFilter; output: MovementRow[] }
  'movements:summary': { input: MovementFilter; output: MovementSummary }

  'transactions:create': { input: TransactionInput; output: Id }
  'transactions:update': { input: Id & { data: TransactionInput }; output: void }
  'transactions:delete': { input: Id; output: void }
  'transactions:settle': { input: Id & { accountId: number; date: string }; output: void }

  'benefits:status': { input: void; output: BenefitStatus[] }
  'benefits:credit': { input: BenefitCreditInput; output: Id }
  'benefits:updateCredit': { input: Id & { data: BenefitCreditInput }; output: void }

  'transfers:create': { input: TransferInput; output: Id }
  'transfers:update': { input: Id & { data: TransferInput }; output: void }
  'transfers:delete': { input: Id; output: void }

  'cards:list': { input: void; output: CardView[] }
  'cards:create': { input: CardInput; output: CardView }
  'cards:update': { input: Id & { data: CardInput }; output: CardView }
  'cards:archive': { input: Id & { archived: boolean }; output: void }
  'cards:delete': { input: Id; output: void }
  'cards:purchases': { input: { cardId: number }; output: PurchaseView[] }
  'cards:invoices': { input: { cardId: number }; output: InvoiceView[] }
  'cards:invoice': { input: { invoiceId: number }; output: InvoiceDetail }
  'purchases:create': { input: PurchaseInput; output: Id }
  'purchases:update': { input: Id & { data: PurchaseInput }; output: void }
  'purchases:delete': { input: Id; output: void }
  'invoices:pay': { input: InvoicePaymentInput; output: Id }
  'invoices:deletePayment': { input: Id; output: void }
  'invoices:createCredit': { input: InvoiceCreditInput; output: number }
  'invoices:deleteCredit': { input: Id; output: void }

  'debts:list': { input: void; output: DebtView[] }
  'debts:summary': { input: void; output: DebtsSummary }
  'debts:create': { input: DebtInput; output: DebtView }
  'debts:update': { input: Id & { data: DebtInput }; output: DebtView }
  'debts:setBalance': { input: Id & { balanceCents: number; date: string }; output: DebtView }
  'debts:delete': { input: Id; output: void }
  'debts:payments': { input: { debtId: number }; output: DebtPaymentView[] }
  'debts:pay': { input: DebtPaymentInput; output: Id }
  'debts:deletePayment': { input: Id; output: void }

  'investments:list': { input: void; output: InvestmentView[] }
  'investments:summary': { input: void; output: InvestmentsSummary }
  'investments:detail': { input: { investmentId: number }; output: InvestmentDetail }
  'investments:create': { input: InvestmentCreateInput; output: InvestmentView }
  'investments:update': { input: Id & { data: InvestmentInput }; output: InvestmentView }
  'investments:archive': { input: Id & { archived: boolean }; output: void }
  'investments:delete': { input: Id; output: void }
  'investments:addTransaction': { input: InvestmentTxInput; output: Id }
  'investments:deleteTransaction': { input: Id; output: void }
  'investments:setValuation': { input: ValuationInput; output: void }
  'investments:deleteValuation': { input: Id; output: void }

  'patrimony:current': { input: void; output: Patrimony }
  'patrimony:history': { input: { months: number }; output: PatrimonyPoint[] }

  'budget:get': { input: { month: string }; output: BudgetView }
  'budget:save': { input: BudgetInput; output: BudgetView }
  'budget:delete': { input: { month: string }; output: void }
  'budget:copyPrevious': { input: { month: string }; output: BudgetView }
  'dashboard:get': { input: { month: string }; output: Dashboard }
  'reports:get': { input: ReportRange; output: Report }

  /** Abre o diálogo "Salvar como" no processo principal; a interface nunca vê caminhos. */
  'spreadsheet:template': { input: void; output: SpreadsheetSaveResult }
  'spreadsheet:export': { input: void; output: SpreadsheetSaveResult }
  /** Abre o diálogo "Abrir" e analisa a planilha; null se o usuário cancelar. */
  'spreadsheet:analyze': { input: void; output: SpreadsheetAnalysis | null }
  /** Só aceita o token da última análise; os dados vêm do processo principal. */
  'spreadsheet:import': { input: SpreadsheetImportInput; output: SpreadsheetImportResult }
  'spreadsheet:cancel': { input: void; output: void }

  /** Abre o diálogo e lê o extrato ou a fatura; null se o usuário cancelar. O caminho nunca sai do processo principal. */
  'statements:open': { input: void; output: StatementOpened | null }
  /** Senha do PDF: usada uma vez e descartada. */
  'statements:unlock': { input: { password: string }; output: StatementOpened }
  /** Compara com o que já está no app. Não grava nada; pode ser repetida com outro destino. */
  'statements:analyze': { input: StatementTarget; output: StatementAnalysis }
  /** Só aceita o token da última análise e as escolhas do usuário; valores e datas vêm do processo principal. */
  'statements:import': { input: StatementImportInput; output: StatementImportResult }
  'statements:cancel': { input: void; output: void }
  'statements:batches': { input: void; output: ImportBatchView[] }
  'statements:undo': { input: Id; output: { removed: number } }
  'categoryRules:list': { input: void; output: CategoryRuleView[] }
  'categoryRules:update': { input: Id & { categoryId: number }; output: void }
  'categoryRules:delete': { input: Id; output: void }

  'profile:get': { input: void; output: Profile }
  'profile:setName': { input: ProfileNameInput; output: Profile }
  /** Abre o diálogo de imagem no processo principal; null se o usuário cancelar. */
  'profile:choosePhoto': { input: void; output: Profile | null }
  'profile:removePhoto': { input: void; output: Profile }
}

export type IpcChannel = keyof IpcContract
export type IpcInput<C extends IpcChannel> = IpcContract[C]['input']
export type IpcOutput<C extends IpcChannel> = IpcContract[C]['output']

/** Lista branca de canais aceitos pelo preload. */
export const IPC_CHANNELS = [
  'app:info',
  'settings:get',
  'settings:update',
  'data:clearValues',
  'accounts:list',
  'accounts:summary',
  'accounts:create',
  'accounts:update',
  'accounts:archive',
  'accounts:delete',
  'accounts:adjust',
  'categories:list',
  'categories:spending',
  'categories:create',
  'categories:update',
  'categories:delete',
  'movements:list',
  'movements:summary',
  'transactions:create',
  'transactions:update',
  'transactions:delete',
  'transactions:settle',
  'benefits:status',
  'benefits:credit',
  'benefits:updateCredit',
  'transfers:create',
  'transfers:update',
  'transfers:delete',
  'cards:list',
  'cards:create',
  'cards:update',
  'cards:archive',
  'cards:delete',
  'cards:purchases',
  'cards:invoices',
  'cards:invoice',
  'purchases:create',
  'purchases:update',
  'purchases:delete',
  'invoices:pay',
  'invoices:deletePayment',
  'invoices:createCredit',
  'invoices:deleteCredit',
  'debts:list',
  'debts:summary',
  'debts:create',
  'debts:update',
  'debts:setBalance',
  'debts:delete',
  'debts:payments',
  'debts:pay',
  'debts:deletePayment',
  'investments:list',
  'investments:summary',
  'investments:detail',
  'investments:create',
  'investments:update',
  'investments:archive',
  'investments:delete',
  'investments:addTransaction',
  'investments:deleteTransaction',
  'investments:setValuation',
  'investments:deleteValuation',
  'patrimony:current',
  'patrimony:history',
  'budget:get',
  'budget:save',
  'budget:delete',
  'budget:copyPrevious',
  'dashboard:get',
  'reports:get',
  'spreadsheet:template',
  'spreadsheet:export',
  'spreadsheet:analyze',
  'spreadsheet:import',
  'spreadsheet:cancel',
  'statements:open',
  'statements:unlock',
  'statements:analyze',
  'statements:import',
  'statements:cancel',
  'statements:batches',
  'statements:undo',
  'categoryRules:list',
  'categoryRules:update',
  'categoryRules:delete',
  'profile:get',
  'profile:setName',
  'profile:choosePhoto',
  'profile:removePhoto'
] as const satisfies readonly IpcChannel[]

/** Resposta padronizada: erros de negócio chegam à interface com mensagem legível. */
export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: string }
