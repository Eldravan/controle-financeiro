/**
 * Formato comum dos extratos e faturas. Cada banco tem o seu leitor, que entrega
 * sempre este formato: prévia, categorias e repetidos não sabem de qual banco veio.
 *
 * Formato de data, de número e idioma do arquivo ficam DENTRO do leitor.
 */

import type { StatementCheck } from '@shared/schemas/statement'
import type { StatementDocument } from './document'

export type { StatementCheck }

/** O que o leitor conseguiu reconhecer na linha, pelo texto do banco. */
export type LineHint =
  | 'compra'
  | 'encargo'
  | 'pagamento_fatura'
  /** Na fatura: pagamento da fatura anterior ou saldo que veio dela. Só serve para a conferência. */
  | 'pagamento_recebido'
  | 'transferencia_propria'
  | 'aplicacao'
  | 'resgate'
  /** Linha informativa de saldo: não é movimentação. */
  | 'saldo'

export interface StatementLine {
  /** Posição no arquivo; identifica a linha dentro da análise. */
  id: string
  /** AAAA-MM-DD. */
  date: string
  /** Texto completo do banco. */
  description: string
  /** Só o nome da loja ou da pessoa, se o banco separar. */
  title: string | null
  /** Centavos com sinal: negativo = gasto ou saída; positivo = entrada ou estorno. */
  amountCents: number
  /** Identificador dado pelo banco, se houver. */
  externalId: string | null
  /** "5/10" na fatura do cartão. */
  installment: { number: number; count: number } | null
  hint: LineHint | null
}

export interface ParsedStatement {
  reader: string
  /** Nome para mostrar ao usuário. Ex.: "Nubank · fatura do cartão". */
  label: string
  target: 'conta' | 'cartao'
  /** Moeda do arquivo (ISO 4217). O app só aceita BRL por enquanto. */
  currency: string
  periodStart: string | null
  periodEnd: string | null
  /** Fatura: mês do vencimento, se o arquivo informar. */
  invoiceMonth: string | null
  /** Fatura: dia do fechamento, se o arquivo informar. */
  closingDate: string | null
  /** O que foi lido bate com o total ou os saldos impressos no arquivo? */
  check: StatementCheck
  /** Extrato: saldo no fim do período. */
  closingBalance: { date: string; cents: number } | null
  lines: StatementLine[]
}

export interface StatementReader {
  id: string
  label: string
  /** Decide pelo conteúdo do arquivo, nunca pelo nome ou pela extensão. */
  recognizes(doc: StatementDocument): boolean
  read(doc: StatementDocument): ParsedStatement
}
