import { transaction, type Db } from './connection'
import { MIGRATIONS, type Migration } from './migrations'

/**
 * Aplica, em ordem, as migrações ainda não executadas.
 * A versão atual fica em PRAGMA user_version e o histórico em schema_migrations.
 * Cada migração roda numa transação: ou é aplicada inteira, ou nada muda.
 */
export function migrate(db: Db, migrations: readonly Migration[] = MIGRATIONS): number {
  validateSequence(migrations)

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version    INTEGER PRIMARY KEY,
      name       TEXT    NOT NULL,
      applied_at TEXT    NOT NULL DEFAULT (datetime('now'))
    );
  `)

  let current = getSchemaVersion(db)
  const latest = migrations.at(-1)?.version ?? 0
  if (current > latest) {
    throw new Error(
      `O banco de dados está na versão ${current}, mais nova que este aplicativo (versão ${latest}). Atualize o aplicativo.`
    )
  }

  for (const m of migrations) {
    if (m.version <= current) continue
    transaction(db, () => {
      db.exec(m.up)
      db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)').run(m.version, m.name)
      db.exec(`PRAGMA user_version = ${m.version}`)
    })
    current = m.version
  }

  const violations = db.prepare('PRAGMA foreign_key_check').all()
  if (violations.length > 0) {
    throw new Error('Falha de integridade referencial após as migrações.')
  }
  return current
}

export function getSchemaVersion(db: Db): number {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined
  return row?.user_version ?? 0
}

function validateSequence(migrations: readonly Migration[]): void {
  migrations.forEach((m, i) => {
    if (m.version !== i + 1) {
      throw new Error(`Migrações fora de sequência: esperado ${i + 1}, encontrado ${m.version}.`)
    }
  })
}
