import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { openDatabase, transaction, type Db } from '../src/main/db/connection'
import { getSchemaVersion, migrate } from '../src/main/db/migrator'
import { MIGRATIONS } from '../src/main/db/migrations'
import { SettingsService } from '../src/main/services/settingsService'
import { createTestDb } from './helpers'

const EXPECTED_TABLES = [
  'accounts',
  'budget_categories',
  'budgets',
  'categories',
  'category_rules',
  'credit_card_purchases',
  'credit_cards',
  'debt_payments',
  'debts',
  'import_batches',
  'import_items',
  'installments',
  'investment_transactions',
  'investment_valuations',
  'investments',
  'invoice_credits',
  'invoice_payments',
  'invoices',
  'profile',
  'schema_migrations',
  'settings',
  'transactions',
  'transfers'
]

const insertAccount = (db: Db, overrides: Record<string, unknown> = {}): number => {
  const a = {
    name: 'Nubank',
    type: 'digital',
    nature: 'convencional',
    initial_balance_cents: 100000,
    initial_balance_date: '2026-12-01',
    color: '#8b5cf6',
    ...overrides
  }
  const r = db
    .prepare(
      'INSERT INTO accounts (name, type, nature, initial_balance_cents, initial_balance_date, color) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(a.name as string, a.type as string, a.nature as string, a.initial_balance_cents as number, a.initial_balance_date as string, a.color as string)
  return Number(r.lastInsertRowid)
}

const balanceOf = (db: Db, id: number): number =>
  (db.prepare('SELECT balance_cents FROM account_balances WHERE account_id = ?').get(id) as { balance_cents: number }).balance_cents

describe('migrações', () => {
  it('cria todas as tabelas na primeira execução', () => {
    const db = createTestDb()
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all()
      .map((r) => (r as { name: string }).name)
    expect(tables).toEqual(EXPECTED_TABLES)
    expect(getSchemaVersion(db)).toBe(MIGRATIONS.length)
  })

  it('é idempotente: rodar de novo não altera nada', () => {
    const db = createTestDb()
    const before = db.prepare('SELECT COUNT(*) AS n FROM categories').get() as { n: number }
    expect(migrate(db)).toBe(MIGRATIONS.length)
    const after = db.prepare('SELECT COUNT(*) AS n FROM categories').get() as { n: number }
    expect(after.n).toBe(before.n)
  })

  it('recusa banco criado por versão mais nova do app', () => {
    const db = createTestDb()
    db.exec('PRAGMA user_version = 999')
    expect(() => migrate(db)).toThrow(/mais nova/)
  })

  it('cadastra as categorias padrão de receitas e despesas', () => {
    const db = createTestDb()
    const rows = db.prepare('SELECT name, kind, food FROM categories').all() as Array<{ name: string; kind: string; food: number }>
    const despesas = rows.filter((r) => r.kind === 'despesa').map((r) => r.name)
    const receitas = rows.filter((r) => r.kind === 'receita').map((r) => r.name)
    expect(despesas).toEqual(expect.arrayContaining(['Alimentação', 'Mercado', 'Moradia', 'Energia elétrica', 'Dívidas', 'Outros']))
    expect(receitas).toEqual(['Salário', 'Freelance', 'Rendimentos', 'Reembolsos', 'Outras receitas'])
    expect(rows.filter((r) => r.food === 1).map((r) => r.name)).toEqual(
      expect.arrayContaining(['Supermercado', 'Padaria', 'Restaurantes', 'Lanchonete', 'Hortifruti', 'Outros alimentos'])
    )
  })
})

describe('integridade do esquema', () => {
  let db: Db
  beforeEach(() => {
    db = createTestDb()
  })

  it('aplica chaves estrangeiras', () => {
    expect(() =>
      db
        .prepare("INSERT INTO transfers (from_account_id, to_account_id, amount_cents, date) VALUES (98, 99, 100, '2026-12-01')")
        .run()
    ).toThrow(/FOREIGN KEY/)
  })

  it('impede excluir categoria em uso', () => {
    const acc = insertAccount(db)
    db.prepare(
      "INSERT INTO transactions (kind, description, amount_cents, category_id, account_id, date, status) VALUES ('despesa', 'Almoço', 3500, 1, ?, '2026-12-02', 'efetivada')"
    ).run(acc)
    expect(() => db.prepare('DELETE FROM categories WHERE id = 1').run()).toThrow(/FOREIGN KEY/)
  })

  it('rejeita datas inválidas, cores inválidas e valores não positivos', () => {
    expect(() => insertAccount(db, { initial_balance_date: '2026-02-30' })).toThrow(/CHECK/)
    expect(() => insertAccount(db, { initial_balance_date: '11/12/2026' })).toThrow(/CHECK/)
    expect(() => insertAccount(db, { color: 'azul' })).toThrow(/CHECK/)
    const acc = insertAccount(db)
    expect(() =>
      db
        .prepare(
          "INSERT INTO transactions (kind, description, amount_cents, category_id, account_id, date, status) VALUES ('despesa', 'X', 0, 1, ?, '2026-12-02', 'efetivada')"
        )
        .run(acc)
    ).toThrow(/CHECK/)
  })

  it('não permite VA/VR com natureza convencional', () => {
    expect(() => insertAccount(db, { type: 'vale_alimentacao', nature: 'convencional' })).toThrow(/CHECK/)
    expect(() => insertAccount(db, { type: 'corrente', nature: 'beneficio' })).toThrow(/CHECK/)
  })

  it('exige conta em lançamento efetivado', () => {
    expect(() =>
      db
        .prepare(
          "INSERT INTO transactions (kind, description, amount_cents, category_id, date, status) VALUES ('despesa', 'Luz', 20000, 1, '2026-12-10', 'efetivada')"
        )
        .run()
    ).toThrow(/CHECK/)
  })

  it('não permite transferência para a mesma conta', () => {
    const acc = insertAccount(db)
    expect(() =>
      db
        .prepare("INSERT INTO transfers (from_account_id, to_account_id, amount_cents, date) VALUES (?, ?, 100, '2026-12-01')")
        .run(acc, acc)
    ).toThrow(/CHECK/)
  })
})

describe('saldo calculado (view account_balances)', () => {
  it('considera somente movimentações efetivadas e transferências sem duplicar', () => {
    const db = createTestDb()
    const nubank = insertAccount(db)
    const carteira = insertAccount(db, { name: 'Dinheiro', type: 'dinheiro', initial_balance_cents: 5000 })
    const tx = db.prepare(
      'INSERT INTO transactions (kind, description, amount_cents, category_id, account_id, date, status) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    tx.run('receita', 'Salário', 500000, 29, nubank, '2026-12-05', 'efetivada')
    tx.run('despesa', 'Mercado', 25050, 2, nubank, '2026-12-06', 'efetivada')
    tx.run('despesa', 'Aluguel (pendente)', 150000, 11, nubank, '2026-12-10', 'pendente')
    db.prepare("INSERT INTO transfers (from_account_id, to_account_id, amount_cents, date) VALUES (?, ?, 20000, '2026-12-07')").run(
      nubank,
      carteira
    )

    expect(balanceOf(db, nubank)).toBe(100000 + 500000 - 25050 - 20000)
    expect(balanceOf(db, carteira)).toBe(5000 + 20000)
    // Patrimônio total: transferência não cria nem destrói dinheiro.
    expect(balanceOf(db, nubank) + balanceOf(db, carteira)).toBe(100000 + 5000 + 500000 - 25050)
  })

  it('ignora movimentações anteriores à data do saldo inicial', () => {
    const db = createTestDb()
    const acc = insertAccount(db, { initial_balance_date: '2026-12-10' })
    db.prepare(
      "INSERT INTO transactions (kind, description, amount_cents, category_id, account_id, date, status) VALUES ('despesa', 'Antiga', 1000, 1, ?, '2026-12-01', 'efetivada')"
    ).run(acc)
    expect(balanceOf(db, acc)).toBe(100000)
  })
})

describe('transações atômicas', () => {
  it('desfaz tudo quando um passo falha', () => {
    const db = createTestDb()
    expect(() =>
      transaction(db, () => {
        insertAccount(db, { name: 'Conta A' })
        insertAccount(db, { color: 'inválida' })
      })
    ).toThrow()
    const n = db.prepare('SELECT COUNT(*) AS n FROM accounts').get() as { n: number }
    expect(n.n).toBe(0)
  })

  it('suporta transações aninhadas', () => {
    const db = createTestDb()
    transaction(db, () => {
      insertAccount(db, { name: 'Externa' })
      expect(() => transaction(db, () => insertAccount(db, { color: 'x' }))).toThrow()
    })
    const n = db.prepare('SELECT COUNT(*) AS n FROM accounts').get() as { n: number }
    expect(n.n).toBe(1)
  })
})

describe('persistência em arquivo', () => {
  let dir: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cf-test-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('mantém dados e configurações após fechar e reabrir', () => {
    const file = join(dir, 'financas.db')

    const db1 = openDatabase(file)
    migrate(db1)
    insertAccount(db1, { name: 'Banco Inter', initial_balance_cents: 80000 })
    new SettingsService(db1).update({ theme: 'escuro', monthStartDay: 5 })
    db1.close()

    const db2 = openDatabase(file)
    expect(migrate(db2)).toBe(MIGRATIONS.length)
    const acc = db2.prepare("SELECT id FROM accounts WHERE name = 'Banco Inter'").get() as { id: number }
    expect(balanceOf(db2, acc.id)).toBe(80000)
    const s = new SettingsService(db2).get()
    expect(s.theme).toBe('escuro')
    expect(s.monthStartDay).toBe(5)
    db2.close()
  })
})
