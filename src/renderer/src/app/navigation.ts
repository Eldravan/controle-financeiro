import {
  ArrowLeftRight,
  BarChart3,
  CreditCard,
  LayoutDashboard,
  PiggyBank,
  Settings,
  Tags,
  Target,
  TrendingUp,
  Wallet,
  type LucideIcon
} from 'lucide-react'

export interface NavItem {
  path: string
  label: string
  icon: LucideIcon
  /** Fase do desenvolvimento em que a tela é entregue. */
  phase: number
  description: string
}

export const NAV_ITEMS: readonly NavItem[] = [
  {
    path: '/',
    label: 'Dashboard',
    icon: LayoutDashboard,
    phase: 5,
    description: 'Visão geral de saldos, receitas, despesas, dívidas e patrimônio.'
  },
  {
    path: '/contas',
    label: 'Contas e Carteiras',
    icon: Wallet,
    phase: 2,
    description: 'Bancos, dinheiro físico, vale-alimentação, vale-refeição e transferências.'
  },
  {
    path: '/lancamentos',
    label: 'Receitas e Despesas',
    icon: ArrowLeftRight,
    phase: 2,
    description: 'Registro, histórico e filtros de todas as movimentações.'
  },
  {
    path: '/categorias',
    label: 'Categorias',
    icon: Tags,
    phase: 2,
    description: 'Categorias de receitas e despesas, com cores e ícones.'
  },
  {
    path: '/cartoes',
    label: 'Cartões de Crédito',
    icon: CreditCard,
    phase: 3,
    description: 'Cartões, compras parceladas, faturas e pagamentos.'
  },
  {
    path: '/dividas',
    label: 'Dívidas',
    icon: PiggyBank,
    phase: 3,
    description: 'Empréstimos, financiamentos e acompanhamento dos pagamentos.'
  },
  {
    path: '/investimentos',
    label: 'Investimentos',
    icon: TrendingUp,
    phase: 4,
    description: 'Aplicações, resgates, rentabilidade e evolução patrimonial.'
  },
  {
    path: '/planejamento',
    label: 'Planejamento Mensal',
    icon: Target,
    phase: 5,
    description: 'Orçamento do mês, limites por categoria e metas.'
  },
  {
    path: '/relatorios',
    label: 'Relatórios',
    icon: BarChart3,
    phase: 5,
    description: 'Gráficos e comparativos por período.'
  },
  {
    path: '/configuracoes',
    label: 'Configurações',
    icon: Settings,
    phase: 1,
    description: 'Tema, exibição e preferências de planejamento.'
  }
]
