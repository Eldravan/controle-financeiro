import { transaction, type Db } from '../db/connection'

/**
 * Tabelas apagadas por "Limpar valores", das que dependem para as de que dependem.
 * Ficam: categories, category_rules (categorias aprendidas), settings e profile.
 */
export const CLEARED_TABLES = [
  'import_items',
  'import_batches',
  'invoice_payments',
  'invoice_credits',
  'installments',
  'credit_card_purchases',
  'invoices',
  'debt_payments',
  'debts',
  'investment_valuations',
  'investment_transactions',
  'investments',
  'budget_categories',
  'budgets',
  'transfers',
  'transactions',
  'credit_cards',
  'accounts'
] as const

export class DataService {
  constructor(private readonly db: Db) {}

  /** Apaga contas, cartões e tudo o que foi lançado, de uma vez ou nada. Não há como desfazer. */
  clearValues(): void {
    transaction(this.db, () => {
      for (const table of CLEARED_TABLES) this.db.exec(`DELETE FROM ${table}`)
    })
    // Tira do arquivo o conteúdo apagado. Se falhar, os dados já saíram do app.
    try {
      this.db.exec('VACUUM; PRAGMA wal_checkpoint(TRUNCATE);')
    } catch (err) {
      console.error('Não foi possível compactar o banco depois de limpar:', err)
    }
  }
}
