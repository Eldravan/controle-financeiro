import type { Migration } from './index'

/**
 * Compras no cartão já em andamento quando o usuário começou a usar o app
 * (ex.: TV em 10x com 4 parcelas pagas). As parcelas já pagas não geram
 * parcela em fatura: só as restantes existem, com a numeração original
 * (5/10…10/10). Nessas compras, first_invoice_month é o mês da fatura da
 * primeira parcela GERADA. Bancos da 1.0 ficam com 0 em todas as compras.
 */
export const migration005: Migration = {
  version: 5,
  name: 'cartao_parcelas_pagas_antes',
  up: /* sql */ `
    ALTER TABLE credit_card_purchases ADD COLUMN paid_installments_before INTEGER NOT NULL DEFAULT 0
      CHECK (paid_installments_before >= 0 AND paid_installments_before < installment_count);
  `
}
