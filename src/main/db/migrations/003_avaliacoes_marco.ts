import type { Migration } from './index'

/**
 * Avaliações de investimento guardam o maior id de aplicação/resgate existente quando
 * foram informadas: movimentações do mesmo dia registradas depois somam ao valor.
 */
export const migration003: Migration = {
  version: 3,
  name: 'avaliacoes_marco',
  up: /* sql */ `
    ALTER TABLE investment_valuations ADD COLUMN tx_mark INTEGER NOT NULL DEFAULT 0;
  `
}
