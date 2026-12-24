import { ProfileService } from './profileService'
import type { AppInfo } from '@shared/ipc'
import { todayIso } from '@shared/date'
import { movementFilterSchema, type MovementFilter, type MovementRow, type MovementSummary } from '@shared/schemas/finance'
import type { Db } from '../db/connection'
import { getSchemaVersion } from '../db/migrator'
import { MovementsRepo } from '../repositories/movementsRepo'
import { AccountService } from './accountService'
import { BenefitService } from './benefitService'
import { CardService } from './cardService'
import { DataService } from './dataService'
import { DebtService } from './debtService'
import { InvestmentService } from './investmentService'
import { PatrimonyService } from './patrimonyService'
import { PlanningService } from './planningService'
import { ReportService } from './reportService'
import { CategoryRuleService } from './categoryRuleService'
import { CategoryService } from './categoryService'
import { SettingsService } from './settingsService'
import { SpreadsheetService } from './spreadsheetService'
import { StatementService } from './statementService'
import { TransactionService } from './transactionService'
import { TransferService } from './transferService'

export interface Services {
  settings: SettingsService
  accounts: AccountService
  categories: CategoryService
  transactions: TransactionService
  transfers: TransferService
  benefits: BenefitService
  cards: CardService
  debts: DebtService
  investments: InvestmentService
  patrimony: PatrimonyService
  planning: PlanningService
  reports: ReportService
  spreadsheet: SpreadsheetService
  categoryRules: CategoryRuleService
  statements: StatementService
  profile: ProfileService
  data: DataService
  movements: {
    list: (filter: MovementFilter) => MovementRow[]
    summary: (filter: MovementFilter) => MovementSummary
  }
  appInfo: () => AppInfo
  /** Data de hoje (ISO) usada pelos serviços. */
  today: () => string
}

export function createServices(
  db: Db,
  meta: { version: string; databasePath: string },
  today: () => string = () => todayIso()
): Services {
  const movements = new MovementsRepo(db)
  const accounts = new AccountService(db)
  const cards = new CardService(db, today)
  const debts = new DebtService(db)
  const investments = new InvestmentService(db, today)
  const settings = new SettingsService(db)
  const benefits = new BenefitService(db, today)
  const patrimony = new PatrimonyService(db, today, { accounts, investments, debts, cards })
  const planning = new PlanningService(db, today, settings)
  const categories = new CategoryService(db)
  const transactions = new TransactionService(db)
  const transfers = new TransferService(db)
  const categoryRules = new CategoryRuleService(db)
  return {
    today,
    profile: new ProfileService(db),
    data: new DataService(db),
    settings,
    accounts,
    categories,
    transactions,
    transfers,
    benefits,
    cards,
    debts,
    investments,
    patrimony,
    planning,
    reports: new ReportService(db, today, { settings, accounts, benefits, cards, debts, investments, patrimony, planning }),
    spreadsheet: new SpreadsheetService(db, today, {
      accounts,
      patrimony,
      categories,
      cards,
      transactions,
      transfers,
      debts,
      investments
    }),
    categoryRules,
    statements: new StatementService(db, today, { accounts, cards, transactions, transfers, investments, rules: categoryRules }),
    movements: {
      list: (f) => movements.list(movementFilterSchema.parse(f)),
      summary: (f) => movements.summary(movementFilterSchema.parse(f))
    },
    appInfo: () => ({ ...meta, schemaVersion: getSchemaVersion(db) })
  }
}
