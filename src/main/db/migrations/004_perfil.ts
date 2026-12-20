import type { Migration } from './index'

/**
 * Perfil opcional (nome de exibição e foto). Uma linha só (id = 1).
 * A foto fica no próprio banco, já reduzida (PNG até 256×256): ao levar o
 * financas.db para outro computador, o perfil vai junto. O caminho do arquivo
 * original nunca é guardado.
 */
export const migration004: Migration = {
  version: 4,
  name: 'perfil',
  up: /* sql */ `
    CREATE TABLE profile (
      id           INTEGER PRIMARY KEY CHECK (id = 1),
      display_name TEXT CHECK (display_name IS NULL OR length(display_name) BETWEEN 1 AND 60),
      photo_png    BLOB CHECK (photo_png IS NULL OR length(photo_png) <= 1048576),
      updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `
}
