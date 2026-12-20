import { migration001 } from './001_inicial'
import { migration002 } from './002_dividas_parcelas_pagas'
import { migration003 } from './003_avaliacoes_marco'
import { migration004 } from './004_perfil'

export interface Migration {
  version: number
  name: string
  up: string
}

/** Lista ordenada de migrações. Nunca altere uma migração já publicada: crie uma nova. */
export const MIGRATIONS: readonly Migration[] = [migration001, migration002, migration003, migration004]
