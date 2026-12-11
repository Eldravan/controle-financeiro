/**
 * Tipos de domínio e rótulos em português compartilhados entre
 * processo principal e interface.
 */

export const ACCOUNT_TYPES = [
  'corrente',
  'poupanca',
  'digital',
  'dinheiro',
  'carteira',
  'vale_alimentacao',
  'vale_refeicao',
  'beneficio',
  'outra'
] as const
export type AccountType = (typeof ACCOUNT_TYPES)[number]

export const ACCOUNT_NATURES = ['convencional', 'beneficio'] as const
export type AccountNature = (typeof ACCOUNT_NATURES)[number]

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  corrente: 'Conta corrente',
  poupanca: 'Conta poupança',
  digital: 'Conta digital',
  dinheiro: 'Dinheiro físico',
  carteira: 'Carteira',
  vale_alimentacao: 'Vale-alimentação',
  vale_refeicao: 'Vale-refeição',
  beneficio: 'Carteira de benefícios',
  outra: 'Outra conta'
}

export const BENEFIT_TYPES: readonly AccountType[] = ['vale_alimentacao', 'vale_refeicao', 'beneficio']
export const CASH_TYPES: readonly AccountType[] = ['dinheiro', 'carteira']

/** Natureza fixa de cada tipo; "outra" é escolhida pelo usuário. */
export function natureOfType(type: AccountType): AccountNature | null {
  if (type === 'outra') return null
  return BENEFIT_TYPES.includes(type) ? 'beneficio' : 'convencional'
}

/** Contas que não podem ficar com saldo negativo (dinheiro em espécie e benefícios). */
export function cannotGoNegative(type: AccountType, nature: AccountNature): boolean {
  return nature === 'beneficio' || CASH_TYPES.includes(type)
}

/** Grupo de exibição para os totais da tela de contas. */
export type AccountGroup = 'banco' | 'dinheiro' | 'beneficio'
export function groupOf(type: AccountType, nature: AccountNature): AccountGroup {
  if (nature === 'beneficio') return 'beneficio'
  return CASH_TYPES.includes(type) ? 'dinheiro' : 'banco'
}

export const TRANSACTION_KINDS = ['receita', 'despesa', 'credito_beneficio', 'ajuste'] as const
export type TransactionKind = (typeof TRANSACTION_KINDS)[number]

export const TRANSACTION_STATUSES = ['efetivada', 'pendente'] as const
export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number]

export const PAYMENT_METHODS = ['pix', 'debito', 'dinheiro', 'transferencia', 'boleto', 'beneficio', 'outro'] as const
export type PaymentMethod = (typeof PAYMENT_METHODS)[number]

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  pix: 'Pix',
  debito: 'Cartão de débito',
  dinheiro: 'Dinheiro',
  transferencia: 'Transferência/TED',
  boleto: 'Boleto',
  beneficio: 'Cartão benefício (VA/VR)',
  outro: 'Outro'
}

export const CATEGORY_KINDS = ['receita', 'despesa'] as const
export type CategoryKind = (typeof CATEGORY_KINDS)[number]

export function statusLabel(kind: TransactionKind, status: TransactionStatus): string {
  if (status === 'pendente') return 'Pendente'
  return kind === 'receita' || kind === 'credito_beneficio' ? 'Recebido' : kind === 'ajuste' ? 'Ajuste' : 'Pago'
}

/** Ícones disponíveis para categorias (nomes do conjunto lucide). */
export const CATEGORY_ICONS = [
  'utensils',
  'utensils-crossed',
  'shopping-cart',
  'shopping-basket',
  'croissant',
  'sandwich',
  'apple',
  'cookie',
  'coffee',
  'pizza',
  'beer',
  'bus',
  'car',
  'fuel',
  'bike',
  'plane',
  'house',
  'droplets',
  'zap',
  'flame',
  'wifi',
  'smartphone',
  'tv',
  'heart-pulse',
  'pill',
  'stethoscope',
  'dumbbell',
  'graduation-cap',
  'book-open',
  'party-popper',
  'gamepad-2',
  'music',
  'film',
  'repeat',
  'shopping-bag',
  'shirt',
  'gift',
  'laptop',
  'wrench',
  'paw-print',
  'baby',
  'landmark',
  'receipt',
  'hand-coins',
  'piggy-bank',
  'briefcase',
  'pen-tool',
  'trending-up',
  'undo-2',
  'plus-circle',
  'wallet',
  'banknote',
  'circle-ellipsis',
  'tag'
] as const
export type CategoryIcon = (typeof CATEGORY_ICONS)[number]

export const COLOR_PALETTE = [
  '#ef4444',
  '#f97316',
  '#f59e0b',
  '#eab308',
  '#84cc16',
  '#22c55e',
  '#16a34a',
  '#14b8a6',
  '#06b6d4',
  '#0ea5e9',
  '#3b82f6',
  '#2563eb',
  '#6366f1',
  '#8b5cf6',
  '#a855f7',
  '#d946ef',
  '#ec4899',
  '#f43f5e',
  '#a16207',
  '#64748b',
  '#737373',
  '#0f172a'
] as const
