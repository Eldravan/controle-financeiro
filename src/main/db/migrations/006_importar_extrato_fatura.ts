import type { Migration } from './index'

/**
 * Importação de extrato e fatura do banco (v1.2).
 *
 *  - invoice_credits: estornos e descontos lançados na fatura. Diminuem o total
 *    da fatura e a despesa da categoria; nunca são receita.
 *  - category_rules: categoria que o usuário escolheu para cada loja.
 *  - import_batches / import_items: o que cada importação criou. Servem para não
 *    importar a mesma linha duas vezes e para desfazer uma importação inteira.
 */
export const migration006: Migration = {
  version: 6,
  name: 'importar_extrato_fatura',
  up: /* sql */ `
    CREATE TABLE invoice_credits (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_id   INTEGER NOT NULL REFERENCES invoices (id) ON DELETE RESTRICT,
      category_id  INTEGER NOT NULL REFERENCES categories (id) ON DELETE RESTRICT,
      description  TEXT    NOT NULL CHECK (length(trim(description)) BETWEEN 1 AND 120),
      amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
      date         TEXT    NOT NULL CHECK (date IS strftime('%Y-%m-%d', date)),
      notes        TEXT,
      created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at   TEXT    NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX ix_invoice_credits_invoice ON invoice_credits (invoice_id);
    CREATE INDEX ix_invoice_credits_category ON invoice_credits (category_id);

    CREATE TABLE category_rules (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      kind         TEXT    NOT NULL CHECK (kind IN ('receita', 'despesa')),
      -- Nome da loja já limpo (sem filial, cidade e códigos), usado na comparação.
      merchant_key TEXT    NOT NULL CHECK (length(merchant_key) BETWEEN 1 AND 200),
      -- Nome como apareceu no banco, só para mostrar ao usuário.
      label        TEXT    NOT NULL CHECK (length(label) BETWEEN 1 AND 200),
      category_id  INTEGER NOT NULL REFERENCES categories (id) ON DELETE CASCADE,
      created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
      updated_at   TEXT    NOT NULL DEFAULT (datetime('now')),
      UNIQUE (kind, merchant_key)
    );
    CREATE INDEX ix_category_rules_category ON category_rules (category_id);

    CREATE TABLE import_batches (
      id            INTEGER PRIMARY KEY AUTOINCREMENT,
      reader        TEXT    NOT NULL,
      file_name     TEXT    NOT NULL,
      account_id    INTEGER REFERENCES accounts (id) ON DELETE CASCADE,
      card_id       INTEGER REFERENCES credit_cards (id) ON DELETE CASCADE,
      invoice_month TEXT,
      created_at    TEXT    NOT NULL DEFAULT (datetime('now')),
      CHECK ((account_id IS NULL) <> (card_id IS NULL))
    );
    CREATE INDEX ix_import_batches_account ON import_batches (account_id);
    CREATE INDEX ix_import_batches_card ON import_batches (card_id);

    CREATE TABLE import_items (
      id           INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_id     INTEGER NOT NULL REFERENCES import_batches (id) ON DELETE CASCADE,
      -- Identificador que o banco deu à linha (pode não existir).
      external_id  TEXT,
      date         TEXT    NOT NULL,
      -- Sinal do extrato: negativo = gasto ou saída; positivo = entrada ou estorno.
      amount_cents INTEGER NOT NULL CHECK (amount_cents <> 0),
      raw_text     TEXT    NOT NULL,
      record_type  TEXT    NOT NULL CHECK (record_type IN (
                     'transacao', 'pendente_pago', 'transferencia', 'pagamento_fatura', 'investimento', 'compra', 'credito', 'parcela')),
      record_id    INTEGER NOT NULL,
      -- Situação anterior do lançamento pendente ou da parcela corrigida, para poder desfazer.
      undo_data    TEXT
    );
    CREATE INDEX ix_import_items_batch ON import_items (batch_id);
    CREATE INDEX ix_import_items_record ON import_items (record_type, record_id);
  `
}
