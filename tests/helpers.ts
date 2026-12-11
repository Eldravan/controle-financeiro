import { openDatabase, type Db } from '../src/main/db/connection'
import { migrate } from '../src/main/db/migrator'

/** Banco em memória com todas as migrações aplicadas. */
export function createTestDb(): Db {
  const db = openDatabase(':memory:')
  migrate(db)
  return db
}
