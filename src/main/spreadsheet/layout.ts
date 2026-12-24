/**
 * Layout da planilha Excel do Controle Financeiro (modelo, exportação e importação).
 *
 * É a única fonte da verdade sobre abas, colunas, rótulos e listas: o gerador do
 * modelo, a exportação e (na Fase 2) a importação leem tudo daqui, para que uma
 * planilha exportada sempre possa ser importada de volta.
 *
 * Estrutura de cada aba de dados:
 *   linha 1 → faixa com a explicação da aba
 *   linha 2 → cabeçalhos (obrigatórios com "*"), com nota explicativa
 *   linha 3 → no modelo, uma linha de EXEMPLO em cinza (ignorada na importação
 *             enquanto continuar igual ao exemplo); na exportação, os dados começam aqui.
 */
import { ACCOUNT_TYPES, ACCOUNT_TYPE_LABELS, PAYMENT_METHODS, PAYMENT_METHOD_LABELS, CATEGORY_ICONS } from '@shared/domain'
import { INVESTMENT_TYPES, INVESTMENT_TYPE_LABELS } from '@shared/schemas/investments'

export const BANNER_ROW = 1
export const HEADER_ROW = 2
export const FIRST_DATA_ROW = 3
/** Linhas cobertas pelas listas suspensas e formatos. */
export const LAST_FORMATTED_ROW = 3000

/* -------------------------------------------------------- listas fixas */

export const YES = 'Sim'
export const NO = 'Não'

export const LISTS = {
  simNao: [YES, NO],
  tiposConta: ACCOUNT_TYPES.map((t) => ACCOUNT_TYPE_LABELS[t]),
  naturezas: ['Dinheiro comum', 'Benefício (VA/VR)'],
  tiposCategoria: ['Despesa', 'Receita'],
  tiposLancamento: ['Despesa', 'Receita', 'Crédito de VA/VR', 'Ajuste de saldo'],
  status: ['Pago/recebido', 'Pendente'],
  formasPagamento: PAYMENT_METHODS.map((m) => PAYMENT_METHOD_LABELS[m]),
  tiposInvestimento: INVESTMENT_TYPES.map((t) => INVESTMENT_TYPE_LABELS[t]),
  movimentosInvestimento: ['Aplicação', 'Resgate'],
  situacoesDivida: ['Ativa', 'Renegociada'],
  icones: [...CATEGORY_ICONS]
} as const
export type ListName = keyof typeof LISTS

/** Rótulos ↔ valores internos. */
export const TRANSACTION_KIND_LABELS = {
  despesa: 'Despesa',
  receita: 'Receita',
  credito_beneficio: 'Crédito de VA/VR',
  ajuste: 'Ajuste de saldo'
} as const
export const STATUS_LABELS = { efetivada: 'Pago/recebido', pendente: 'Pendente' } as const
export const CATEGORY_KIND_LABELS = { despesa: 'Despesa', receita: 'Receita' } as const
export const NATURE_LABELS = { convencional: 'Dinheiro comum', beneficio: 'Benefício (VA/VR)' } as const
export const INVESTMENT_TX_LABELS = { aplicacao: 'Aplicação', resgate: 'Resgate' } as const
export const DEBT_STATUS_LABELS = { ativa: 'Ativa', renegociada: 'Renegociada' } as const

/* --------------------------------------------------------------- abas */

export type ColumnType = 'text' | 'money' | 'signedMoney' | 'date' | 'month' | 'int' | 'percent'

/** Lista suspensa: uma lista fixa ou a coluna de nomes de outra aba. */
export type ColumnList = { fixed: ListName } | { sheet: SheetKey }

export interface ColumnDef {
  key: string
  header: string
  required: boolean
  type: ColumnType
  width: number
  note: string
  list?: ColumnList
  /** Faixa aceita (inteiros e valores). */
  min?: number
  max?: number
  maxLength?: number
}

export interface SheetDef {
  key: SheetKey
  name: string
  /** Texto da faixa no topo da aba. */
  banner: string
  /** Cor da aba e da faixa. */
  color: string
  columns: ColumnDef[]
  /** Linha de exemplo do modelo (mesma ordem das colunas). */
  example: Array<string | number | Date | null>
}

export type SheetKey =
  | 'contas'
  | 'cartoes'
  | 'categorias'
  | 'lancamentos'
  | 'compras'
  | 'transferencias'
  | 'pagamentosFatura'
  | 'estornos'
  | 'dividas'
  | 'pagamentosDivida'
  | 'investimentos'
  | 'movInvestimentos'
  | 'valoresInvestimentos'

const d = (iso: string): Date => new Date(`${iso}T00:00:00Z`)

const text = (key: string, header: string, width: number, note: string, extra: Partial<ColumnDef> = {}): ColumnDef => ({
  key,
  header,
  required: false,
  type: 'text',
  width,
  note,
  ...extra
})
const req = (c: ColumnDef): ColumnDef => ({ ...c, required: true })

export const SHEETS: SheetDef[] = [
  {
    key: 'contas',
    name: 'Contas',
    color: '2563EB',
    banner:
      'CONTAS — todo lugar onde você tem dinheiro: banco, conta digital, dinheiro na carteira, VA, VR. Uma linha por conta, com o saldo de uma data que você saiba.',
    columns: [
      req(text('nome', 'Nome', 26, 'Como você chama esta conta. Ex.: Nubank, Carteira, VR.\nNão repita nomes: as outras abas usam este nome para achar a conta.', { maxLength: 80 })),
      req(text('tipo', 'Tipo', 24, 'Escolha na lista. VA e VR ficam separados do seu dinheiro.', { list: { fixed: 'tiposConta' } })),
      req({ key: 'saldoInicial', header: 'Saldo inicial', required: true, type: 'signedMoney', width: 16, note: 'Quanto havia na conta na data ao lado. Ex.: 1.250,00\nConta bancária pode ser negativa (cheque especial).' }),
      req({ key: 'dataSaldo', header: 'Data do saldo', required: true, type: 'date', width: 15, note: 'Dia em que a conta tinha o saldo inicial (DD/MM/AAAA).\nLançamentos dessa conta não podem ser anteriores a esta data.' }),
      text('instituicao', 'Instituição', 20, 'Banco ou empresa (opcional). Ex.: Nubank, Caixa, Alelo.', { maxLength: 80 }),
      text('natureza', 'Natureza', 18, 'Só para o tipo "Outra conta": é dinheiro comum ou benefício (VA/VR)? Nos outros tipos, deixe em branco.', { list: { fixed: 'naturezas' } }),
      { key: 'creditoMensal', header: 'Crédito mensal do benefício', required: false, type: 'money', width: 18, note: 'Só para VA/VR: valor que cai todo mês. Nas outras contas, deixe em branco.' },
      { key: 'diaCredito', header: 'Dia do crédito', required: false, type: 'int', width: 12, min: 1, max: 31, note: 'Só para VA/VR: dia do mês em que o benefício cai (1 a 31).' },
      text('cor', 'Cor', 11, 'Opcional. Cor no formato #RRGGBB. Em branco, o app escolhe.'),
      text('observacoes', 'Observações', 28, 'Opcional.', { maxLength: 500 }),
      text('arquivada', 'Arquivada', 11, 'Sim = escondida das listas (o histórico continua). Em branco = Não.', { list: { fixed: 'simNao' } })
    ],
    example: ['Nubank', 'Conta digital', 1250, d('2026-12-01'), 'Nubank', null, null, null, null, null, null]
  },
  {
    key: 'cartoes',
    name: 'Cartões',
    color: '7C5CFF',
    banner:
      'CARTÕES DE CRÉDITO — um por linha. Com os dias de fechamento e vencimento, o app sabe em que fatura cai cada compra.',
    columns: [
      req(text('nome', 'Nome', 24, 'Como você chama o cartão. Ex.: Nubank Roxinho.\nNão repita nomes.', { maxLength: 60 })),
      req({ key: 'limite', header: 'Limite', required: true, type: 'money', width: 15, note: 'Limite total do cartão. Ex.: 5.000,00' }),
      req({ key: 'diaFechamento', header: 'Dia de fechamento', required: true, type: 'int', width: 14, min: 1, max: 31, note: 'Dia em que a fatura fecha (1 a 31). Compras nesse dia ou depois vão para a fatura seguinte.' }),
      req({ key: 'diaVencimento', header: 'Dia de vencimento', required: true, type: 'int', width: 14, min: 1, max: 31, note: 'Dia em que a fatura vence (1 a 31).' }),
      text('instituicao', 'Instituição', 18, 'Opcional. Ex.: Nubank, Itaú.', { maxLength: 80 }),
      text('cor', 'Cor', 11, 'Opcional. Cor no formato #RRGGBB.'),
      text('observacoes', 'Observações', 28, 'Opcional.', { maxLength: 500 }),
      text('arquivado', 'Arquivado', 11, 'Sim = escondido das listas. Em branco = Não.', { list: { fixed: 'simNao' } })
    ],
    example: ['Nubank Roxinho', 5000, 3, 10, 'Nubank', null, null, null]
  },
  {
    key: 'categorias',
    name: 'Categorias',
    color: 'F47230',
    banner:
      'CATEGORIAS — as gavetinhas dos seus gastos e receitas. Já vêm as categorias padrão do app: use, apague as que não quiser ou crie novas.',
    columns: [
      req(text('nome', 'Nome', 24, 'Nome da categoria. Ex.: Mercado, Salário.', { maxLength: 50 })),
      req(text('tipo', 'Tipo', 12, 'Despesa ou Receita.', { list: { fixed: 'tiposCategoria' } })),
      text('alimentacao', 'É alimentação?', 14, 'Sim = sugerida para compras com VA/VR. Em branco = Não.', { list: { fixed: 'simNao' } }),
      text('cor', 'Cor', 11, 'Opcional. Cor no formato #RRGGBB.'),
      text('icone', 'Ícone', 18, 'Opcional. Nome do ícone (lista). Em branco, o app usa uma etiqueta.', { list: { fixed: 'icones' } })
    ],
    example: ['Academia', 'Despesa', 'Não', '#ec4899', 'dumbbell']
  },
  {
    key: 'lancamentos',
    name: 'Lançamentos',
    color: '00A383',
    banner:
      'LANÇAMENTOS — o dia a dia: despesas pagas com conta ou dinheiro, receitas, crédito de VA/VR e ajustes. Compras no CARTÃO DE CRÉDITO vão na aba "Compras no cartão".',
    columns: [
      req({ key: 'data', header: 'Data', required: true, type: 'date', width: 13, note: 'Dia do lançamento (DD/MM/AAAA).' }),
      req(text('tipo', 'Tipo', 18, 'Despesa, Receita, Crédito de VA/VR (o benefício que caiu) ou Ajuste de saldo (correção; pode ser negativo).', { list: { fixed: 'tiposLancamento' } })),
      req(text('descricao', 'Descrição', 28, 'O que foi. Ex.: Feira da semana, Salário de dezembro.', { maxLength: 120 })),
      req({ key: 'valor', header: 'Valor', required: true, type: 'signedMoney', width: 14, note: 'Valor positivo. Ex.: 45,90\nSó o "Ajuste de saldo" pode ser negativo.' }),
      text('categoria', 'Categoria', 20, 'Obrigatória para Despesa e Receita. Escolha na lista (vem da aba Categorias).\nCrédito de VA/VR e Ajuste não têm categoria.', { list: { sheet: 'categorias' } }),
      text('conta', 'Conta', 20, 'Conta de onde saiu ou para onde entrou o dinheiro (lista da aba Contas).\nObrigatória quando já foi pago/recebido.', { list: { sheet: 'contas' } }),
      req(text('status', 'Status', 15, 'Pago/recebido = já aconteceu e mexe no saldo.\nPendente = ainda vai acontecer (não mexe no saldo).', { list: { fixed: 'status' } })),
      { key: 'vencimento', header: 'Vencimento', required: false, type: 'date', width: 13, note: 'Opcional. Para contas a pagar ou a receber.' },
      text('formaPagamento', 'Forma de pagamento', 22, 'Opcional. Pix, débito, dinheiro…', { list: { fixed: 'formasPagamento' } }),
      text('estabelecimento', 'Onde', 18, 'Opcional. Loja, pessoa ou empresa.', { maxLength: 80 }),
      text('observacoes', 'Observações', 26, 'Opcional.', { maxLength: 500 })
    ],
    example: [d('2026-12-05'), 'Despesa', 'Feira da semana', 45.9, 'Mercado', 'Nubank', 'Pago/recebido', null, 'Pix', 'Sacolão', null]
  },
  {
    key: 'compras',
    name: 'Compras no cartão',
    color: '7C5CFF',
    banner:
      'COMPRAS NO CARTÃO DE CRÉDITO — uma linha por compra, com o valor TOTAL e o número de parcelas. O app divide e coloca cada parcela na fatura certa.',
    columns: [
      req({ key: 'data', header: 'Data da compra', required: true, type: 'date', width: 14, note: 'Dia da compra (DD/MM/AAAA).' }),
      req(text('cartao', 'Cartão', 20, 'Cartão usado (lista da aba Cartões).', { list: { sheet: 'cartoes' } })),
      req(text('descricao', 'Descrição', 26, 'O que foi comprado.', { maxLength: 120 })),
      req({ key: 'valorTotal', header: 'Valor total', required: true, type: 'money', width: 14, note: 'Valor TOTAL da compra (não o da parcela). Ex.: 900,00' }),
      req({ key: 'parcelas', header: 'Parcelas', required: true, type: 'int', width: 10, min: 1, max: 72, note: 'Em quantas vezes (1 a 72). À vista = 1.' }),
      { key: 'parcelasPagas', header: 'Parcelas já pagas', required: false, type: 'int', width: 12, min: 0, max: 71, note: 'Opcional. Para compras que já estavam em andamento quando você começou a usar o app.\nEx.: 10x com 4 já pagas → o app lança da 5/10 à 10/10. As já pagas não contam como despesa nem ocupam limite.\nDe 0 até o total de parcelas menos 1. Em branco = 0.' },
      req(text('categoria', 'Categoria', 20, 'Categoria de despesa (lista da aba Categorias).', { list: { sheet: 'categorias' } })),
      { key: 'primeiraFatura', header: 'Mês da 1ª fatura', required: false, type: 'month', width: 15, note: 'Opcional (MM/AAAA). Mês em que vence a fatura da 1ª parcela lançada.\nEm branco, o app calcula pela data da compra (com parcelas já pagas: a próxima fatura em aberto).' },
      text('observacoes', 'Observações', 26, 'Opcional.', { maxLength: 500 }),
      { key: 'primeiraParcela', header: 'Valor da 1ª parcela', required: false, type: 'money', width: 14, note: 'Opcional. Só se a 1ª parcela for diferente das outras.\nEm branco, o app divide o total por igual.' }
    ],
    example: [d('2026-12-05'), 'Nubank Roxinho', 'TV da sala', 900, 3, null, 'Tecnologia', null, null, null]
  },
  {
    key: 'transferencias',
    name: 'Transferências',
    color: '2563EB',
    banner:
      'TRANSFERÊNCIAS — dinheiro mudando de lugar entre contas SUAS (ex.: saque, banco → carteira). Não é receita nem despesa.',
    columns: [
      req({ key: 'data', header: 'Data', required: true, type: 'date', width: 13, note: 'Dia da transferência.' }),
      req(text('de', 'De (conta)', 20, 'Conta de onde o dinheiro saiu.', { list: { sheet: 'contas' } })),
      req(text('para', 'Para (conta)', 20, 'Conta para onde o dinheiro foi.', { list: { sheet: 'contas' } })),
      req({ key: 'valor', header: 'Valor', required: true, type: 'money', width: 14, note: 'Valor transferido.' }),
      text('descricao', 'Descrição', 26, 'Opcional. Ex.: Saque.', { maxLength: 120 })
    ],
    example: [d('2026-12-06'), 'Nubank', 'Carteira', 200, 'Saque']
  },
  {
    key: 'pagamentosFatura',
    name: 'Pagamentos de fatura',
    color: '7C5CFF',
    banner:
      'PAGAMENTOS DE FATURA — quando você paga a fatura do cartão. NÃO é uma nova despesa: as compras já foram contadas.',
    columns: [
      req({ key: 'data', header: 'Data do pagamento', required: true, type: 'date', width: 15, note: 'Dia em que você pagou.' }),
      req(text('cartao', 'Cartão', 20, 'Cartão da fatura (lista da aba Cartões).', { list: { sheet: 'cartoes' } })),
      req({ key: 'fatura', header: 'Fatura (mês)', required: true, type: 'month', width: 13, note: 'Mês de VENCIMENTO da fatura paga (MM/AAAA).' }),
      req(text('conta', 'Pago com a conta', 20, 'Conta de onde saiu o dinheiro.', { list: { sheet: 'contas' } })),
      req({ key: 'valor', header: 'Valor pago', required: true, type: 'money', width: 14, note: 'Quanto você pagou. Pode ser só uma parte da fatura.' })
    ],
    example: [d('2027-01-10'), 'Nubank Roxinho', d('2027-01-01'), 'Nubank', 300]
  },
  {
    key: 'estornos',
    name: 'Estornos no cartão',
    color: '7C5CFF',
    banner:
      'ESTORNOS NO CARTÃO — dinheiro que a loja ou o banco devolveu na fatura. Diminui a fatura e o gasto da categoria. NÃO é receita.',
    columns: [
      req({ key: 'data', header: 'Data do estorno', required: true, type: 'date', width: 15, note: 'Dia em que o estorno apareceu (DD/MM/AAAA).' }),
      req(text('cartao', 'Cartão', 20, 'Cartão que recebeu o estorno (lista da aba Cartões).', { list: { sheet: 'cartoes' } })),
      req(text('descricao', 'Descrição', 26, 'O que foi estornado.', { maxLength: 120 })),
      req({ key: 'valor', header: 'Valor estornado', required: true, type: 'money', width: 15, note: 'Valor positivo. Ex.: 80,00' }),
      req(text('categoria', 'Categoria', 20, 'A mesma categoria da compra estornada (lista da aba Categorias).', { list: { sheet: 'categorias' } })),
      { key: 'fatura', header: 'Fatura (mês)', required: false, type: 'month', width: 13, note: 'Opcional (MM/AAAA). Mês de VENCIMENTO da fatura em que o estorno aparece.\nEm branco, o app calcula pela data.' },
      text('observacoes', 'Observações', 26, 'Opcional.', { maxLength: 500 })
    ],
    example: [d('2026-12-08'), 'Nubank Roxinho', 'Estorno da camiseta', 80, 'Vestuário', null, null]
  },
  {
    key: 'dividas',
    name: 'Dívidas',
    color: 'E5484D',
    banner:
      'DÍVIDAS — empréstimos, financiamentos, acordos. Uma linha por dívida, com quanto você deve numa data.',
    columns: [
      req(text('nome', 'Nome', 24, 'Como você chama a dívida. Não repita nomes.', { maxLength: 80 })),
      req({ key: 'valorOriginal', header: 'Valor original', required: true, type: 'money', width: 15, note: 'Valor contratado no início.' }),
      req({ key: 'saldo', header: 'Saldo devedor', required: true, type: 'money', width: 15, note: 'Quanto você deve na data ao lado (pode incluir juros).' }),
      req({ key: 'dataSaldo', header: 'Data do saldo', required: true, type: 'date', width: 14, note: 'Dia em que o saldo devedor era esse.' }),
      req({ key: 'dataContrato', header: 'Data do contrato', required: true, type: 'date', width: 14, note: 'Quando a dívida começou.' }),
      text('credor', 'Credor', 18, 'Opcional. Banco, loja ou pessoa.', { maxLength: 80 }),
      { key: 'juros', header: 'Juros ao mês (%)', required: false, type: 'percent', width: 14, min: 0, max: 1000, note: 'Opcional. Ex.: 1,99 para 1,99% ao mês.' },
      { key: 'vencimentoFinal', header: 'Vencimento final', required: false, type: 'date', width: 14, note: 'Opcional. Data da última parcela.' },
      { key: 'totalParcelas', header: 'Total de parcelas', required: false, type: 'int', width: 12, min: 1, max: 600, note: 'Opcional.' },
      { key: 'valorParcela', header: 'Valor da parcela', required: false, type: 'money', width: 14, note: 'Opcional.' },
      { key: 'parcelasPagasAntes', header: 'Parcelas pagas antes do app', required: false, type: 'int', width: 16, min: 0, max: 600, note: 'Opcional. Quantas parcelas você já tinha pago antes de usar o app. Em branco = 0.' },
      text('situacao', 'Situação', 13, 'Ativa ou Renegociada. Em branco = Ativa.', { list: { fixed: 'situacoesDivida' } }),
      text('observacoes', 'Observações', 26, 'Opcional.', { maxLength: 500 })
    ],
    example: ['Empréstimo do carro', 12000, 8000, d('2026-12-01'), d('2026-01-15'), 'Banco X', 1.99, null, 24, 600, 8, 'Ativa', null]
  },
  {
    key: 'pagamentosDivida',
    name: 'Pagamentos de dívidas',
    color: 'E5484D',
    banner:
      'PAGAMENTOS DE DÍVIDAS — cada parcela ou valor pago. Pagamento de dívida não é despesa, mas reduz a sobra do mês.',
    columns: [
      req({ key: 'data', header: 'Data', required: true, type: 'date', width: 13, note: 'Dia do pagamento.' }),
      req(text('divida', 'Dívida', 22, 'Dívida paga (lista da aba Dívidas).', { list: { sheet: 'dividas' } })),
      req({ key: 'valor', header: 'Valor pago', required: true, type: 'money', width: 14, note: 'Quanto saiu do seu bolso.' }),
      { key: 'abatido', header: 'Quanto abateu da dívida', required: false, type: 'money', width: 16, note: 'Opcional. Parte que reduziu a dívida; o resto foi juros.\nEm branco = o valor pago inteiro.' },
      text('conta', 'Pago com a conta', 20, 'Conta de onde saiu o dinheiro. Em branco = pago fora das contas do app.', { list: { sheet: 'contas' } }),
      { key: 'parcela', header: 'Nº da parcela', required: false, type: 'int', width: 11, min: 1, max: 600, note: 'Opcional.' },
      text('jaNoSaldo', 'Já incluído no saldo devedor?', 18, 'Sim = este pagamento já estava descontado no "Saldo devedor" da aba Dívidas.\nEm branco: Sim se a data for até a "Data do saldo"; Não se for depois.', { list: { fixed: 'simNao' } }),
      text('observacoes', 'Observações', 24, 'Opcional.', { maxLength: 300 })
    ],
    example: [d('2026-12-15'), 'Empréstimo do carro', 600, 450, 'Nubank', 9, null, null]
  },
  {
    key: 'investimentos',
    name: 'Investimentos',
    color: '00A383',
    banner:
      'INVESTIMENTOS — um por linha. Os valores aplicados e resgatados vão na aba "Movimentações de investimentos".',
    columns: [
      req(text('nome', 'Nome', 24, 'Como você chama o investimento. Não repita nomes.', { maxLength: 80 })),
      req(text('tipo', 'Tipo', 22, 'Escolha na lista.', { list: { fixed: 'tiposInvestimento' } })),
      req({ key: 'dataAplicacao', header: 'Data da aplicação', required: true, type: 'date', width: 15, note: 'Quando começou.' }),
      text('instituicao', 'Instituição', 18, 'Opcional. Banco ou corretora.', { maxLength: 80 }),
      text('observacoes', 'Observações', 26, 'Opcional.', { maxLength: 500 }),
      text('arquivado', 'Arquivado', 11, 'Sim = escondido das listas. Em branco = Não.', { list: { fixed: 'simNao' } })
    ],
    example: ['Reserva no CDB', 'CDB', d('2026-06-01'), 'Banco X', null, null]
  },
  {
    key: 'movInvestimentos',
    name: 'Movimentações de investimentos',
    color: '00A383',
    banner:
      'MOVIMENTAÇÕES DE INVESTIMENTOS — aplicações (dinheiro indo para o investimento) e resgates (voltando). Só mudam o dinheiro de lugar: não são despesa nem receita.',
    columns: [
      req({ key: 'data', header: 'Data', required: true, type: 'date', width: 13, note: 'Dia da movimentação.' }),
      req(text('investimento', 'Investimento', 22, 'Lista da aba Investimentos.', { list: { sheet: 'investimentos' } })),
      req(text('tipo', 'Tipo', 13, 'Aplicação ou Resgate.', { list: { fixed: 'movimentosInvestimento' } })),
      req({ key: 'valor', header: 'Valor', required: true, type: 'money', width: 14, note: 'Valor aplicado ou resgatado.' }),
      text('conta', 'Conta', 20, 'Conta de onde saiu (aplicação) ou para onde voltou (resgate).\nEm branco = já estava investido antes do app (não mexe em nenhuma conta).', { list: { sheet: 'contas' } }),
      text('observacoes', 'Observações', 24, 'Opcional.', { maxLength: 300 })
    ],
    example: [d('2026-06-01'), 'Reserva no CDB', 'Aplicação', 5000, null, 'Já estava investido']
  },
  {
    key: 'valoresInvestimentos',
    name: 'Valores dos investimentos',
    color: '00A383',
    banner:
      'VALORES DOS INVESTIMENTOS — quanto cada investimento valia numa data, segundo o extrato. O app calcula o rendimento.',
    columns: [
      req({ key: 'data', header: 'Data', required: true, type: 'date', width: 13, note: 'Data do extrato.' }),
      req(text('investimento', 'Investimento', 22, 'Lista da aba Investimentos.', { list: { sheet: 'investimentos' } })),
      req({ key: 'valor', header: 'Valor atual', required: true, type: 'money', width: 15, note: 'Quanto o investimento valia nesse dia.' }),
      { key: 'incluidasMesmoDia', header: 'Movimentações do mesmo dia já incluídas', required: false, type: 'int', width: 20, min: 0, max: 100000, note: 'Pode deixar em branco.\nSó importa se houve aplicação/resgate NESTE MESMO DIA: diga quantas delas (na ordem da outra aba) já estão dentro deste valor. Em branco = todas.' }
    ],
    example: [d('2026-12-01'), 'Reserva no CDB', 5230.4, null]
  }
]

export const SHEET_BY_KEY: Record<SheetKey, SheetDef> = Object.fromEntries(SHEETS.map((s) => [s.key, s])) as Record<SheetKey, SheetDef>

export const START_SHEET_NAME = 'Comece aqui'
export const LISTS_SHEET_NAME = 'Listas'
export const SUMMARY_SHEET_NAME = 'Resumo'

/** Abas que o importador ignora. */
export const NON_DATA_SHEETS = [START_SHEET_NAME, LISTS_SHEET_NAME, SUMMARY_SHEET_NAME]

/** Ordem sugerida de preenchimento, com o que cada aba significa (aba "Comece aqui"). */
export const FILL_ORDER: Array<{ sheet: SheetKey; when: string }> = [
  { sheet: 'contas', when: 'Sempre. Comece por aqui.' },
  { sheet: 'cartoes', when: 'Se você usa cartão de crédito.' },
  { sheet: 'categorias', when: 'Só se quiser criar categorias novas (as padrão já estão lá).' },
  { sheet: 'lancamentos', when: 'Sempre: o seu dia a dia.' },
  { sheet: 'compras', when: 'Compras no cartão de crédito.' },
  { sheet: 'transferencias', when: 'Dinheiro entre contas suas.' },
  { sheet: 'pagamentosFatura', when: 'Faturas de cartão que você pagou.' },
  { sheet: 'estornos', when: 'Compras do cartão que foram devolvidas.' },
  { sheet: 'dividas', when: 'Se você tem dívidas ou financiamentos.' },
  { sheet: 'pagamentosDivida', when: 'Pagamentos dessas dívidas.' },
  { sheet: 'investimentos', when: 'Se você tem dinheiro investido.' },
  { sheet: 'movInvestimentos', when: 'Aplicações e resgates.' },
  { sheet: 'valoresInvestimentos', when: 'Quanto os investimentos valem (do extrato).' }
]
