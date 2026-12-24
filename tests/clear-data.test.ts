import { describe, expect, it } from 'vitest'
import { CLEARED_TABLES } from '../src/main/services/dataService'
import { createServices } from '../src/main/services'
import { createTestDb } from './helpers'
import { account } from './fixtures'

const KEPT = ['categories', 'category_rules', 'profile', 'schema_migrations', 'settings']

describe('Limpar valores', () => {
  it('toda tabela do banco está na lista de apagar ou na de manter', () => {
    const tables = createTestDb()
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((t) => t.name as string)
    expect([...CLEARED_TABLES, ...KEPT].sort()).toEqual(tables.sort())
  })

  it('apaga contas, cartões e lançamentos, e mantém categorias, aprendidas, perfil e configurações', () => {
    const db = createTestDb()
    const s = createServices(db, { version: 't', databasePath: ':memory:' }, () => '2026-12-10')
    const count = (t: string): number => (db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n
    const mine = s.categories.create({ name: 'Inventada', kind: 'despesa', color: '#2563eb', icon: 'tag', food: false })
    db.prepare("INSERT INTO category_rules (kind, merchant_key, label, category_id) VALUES ('despesa', 'loja', 'Loja', ?)").run(mine.id)
    s.settings.update({ theme: 'escuro', monthStartDay: 5 })
    const acc = s.accounts.create(account({ initialBalanceCents: 500_000, initialBalanceDate: '2026-10-01' }))
    const card = s.cards.create({ name: 'Cartão', limitCents: 500_000, closingDay: 3, dueDay: 10, color: '#8b5cf6' })
    s.cards.createPurchase({ cardId: card.id, description: 'X', totalCents: 30_000, categoryId: mine.id, purchaseDate: '2026-11-05', installmentCount: 3 })
    const inv = s.cards.listInvoices(card.id)[0]!
    s.cards.createCredit({ cardId: card.id, description: 'E', amountCents: 1_000, categoryId: mine.id, date: '2026-11-06', invoiceMonth: inv.referenceMonth })
    s.cards.payInvoice({ invoiceId: inv.id, accountId: acc.id, amountCents: 9_000, date: '2026-12-09' })
    db.prepare("INSERT INTO import_batches (reader, file_name, account_id) VALUES ('x', 'x', ?)").run(acc.id)
    const categories = s.categories.list().map((c) => c.name)

    s.data.clearValues()

    for (const t of CLEARED_TABLES) expect([t, count(t)]).toEqual([t, 0])
    expect(s.categories.list().map((c) => c.name)).toEqual(categories)
    expect(count('category_rules')).toBe(1)
    expect(s.settings.get()).toMatchObject({ theme: 'escuro', monthStartDay: 5 })
    expect(s.patrimony.current().netWorthCents).toBe(0)
    // O app continua funcionando depois de limpar.
    expect(s.accounts.create(account({})).id).toBeGreaterThan(0)
  })
})
