import { DomainError } from '@shared/errors'
import type { StatementDocument } from '../document'
import type { ParsedStatement, StatementReader } from '../types'
import { itauConta } from './itauConta'
import { nubankCartao } from './nubankCartao'

/** Para incluir um banco, crie o leitor dele e some aqui. O resto do app não muda. */
export const READERS: StatementReader[] = [nubankCartao, itauConta]

export function parseStatement(doc: StatementDocument): ParsedStatement {
  const reader = READERS.find((r) => r.recognizes(doc))
  if (!reader) {
    throw new DomainError(`O app abriu o arquivo, mas não conhece esse formato. Por enquanto ele lê: ${READERS.map((r) => r.label).join('; ')}.`)
  }
  return reader.read(doc)
}
