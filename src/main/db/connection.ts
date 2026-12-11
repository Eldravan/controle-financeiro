import { DatabaseSync } from 'node:sqlite'

/**
 * Acesso ao SQLite usando o módulo nativo do Node embutido no Electron
 * (node:sqlite). Não há dependência binária extra para compilar ou instalar.
 */
export type Db = DatabaseSync

export function openDatabase(file: string): Db {
  const db = new DatabaseSync(file)
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
  `)
  return db
}

let savepointSeq = 0

/**
 * Executa fn de forma atômica. Usa SAVEPOINT, então pode ser aninhada:
 * se qualquer passo falhar, nada do bloco é gravado.
 */
export function transaction<T>(db: Db, fn: () => T): T {
  const name = `sp_${++savepointSeq}`
  db.exec(`SAVEPOINT ${name}`)
  try {
    const result = fn()
    db.exec(`RELEASE ${name}`)
    return result
  } catch (err) {
    db.exec(`ROLLBACK TO ${name}`)
    db.exec(`RELEASE ${name}`)
    throw err
  }
}
