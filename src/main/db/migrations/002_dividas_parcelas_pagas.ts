import type { Migration } from './index'

/**
 * Dívidas cadastradas já em andamento: guarda quantas parcelas foram pagas
 * antes de começar a usar o aplicativo, e o marco do último saldo informado:
 * pagamentos com id maior que balance_mark_payment_id abatem o saldo devedor.
 */
export const migration002: Migration = {
  version: 2,
  name: 'dividas_parcelas_pagas_antes',
  up: /* sql */ `
    ALTER TABLE debts ADD COLUMN paid_installments_before INTEGER NOT NULL DEFAULT 0
      CHECK (paid_installments_before >= 0);
    ALTER TABLE debts ADD COLUMN balance_mark_payment_id INTEGER NOT NULL DEFAULT 0;
    CREATE INDEX ix_debt_payments_account ON debt_payments (account_id);
    CREATE INDEX ix_invoice_payments_account ON invoice_payments (account_id);
  `
}
