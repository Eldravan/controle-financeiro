import type { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertCircle,
  ArrowDownCircle,
  ArrowUpCircle,
  CalendarClock,
  CreditCard,
  Landmark,
  Plus,
  Scale,
  Target,
  Ticket,
  Wallet
} from 'lucide-react'
import { formatDateBR, todayIso } from '@shared/date'
import type { Dashboard, UpcomingItem } from '@shared/schemas/planning'
import type { PatrimonyPoint } from '@shared/schemas/investments'
import { call } from '@renderer/lib/api'
import { cn } from '@renderer/lib/cn'
import { useData } from '@renderer/lib/data'
import { useMoney } from '@renderer/hooks/useMoney'
import { useFinancialMonth } from '@renderer/hooks/useFinancialMonth'
import { Button } from '@renderer/components/ui/Button'
import { Card, CardHeader } from '@renderer/components/ui/Card'
import { Badge, EmptyState, ErrorBox, MonthNavigator, StatCard } from '@renderer/components/ui/Misc'
import { Meter, StateLabel } from '@renderer/components/ui/Meter'
import { NetWorthChart } from '@renderer/features/investimentos/NetWorthChart'
import { Legend, MonthBars, MonthTable, RankedBars, TableToggle, useSeriesColors } from '@renderer/features/relatorios/charts'

export function DashboardPage(): ReactNode {
  const { month, setMonth, period } = useFinancialMonth()
  const { data, error } = useData(() => Promise.all([call('dashboard:get', { month }), call('patrimony:history', { months: 12 })]), [month])
  if (error) return <ErrorBox message={error} />
  if (!data) return null
  const [d, history] = data
  return (
    <div className="space-y-5">
      <MonthNavigator month={month} onChange={setMonth} period={period} />
      {d.counts.accounts === 0 ? <Welcome /> : <Content d={d} history={history} />}
    </div>
  )
}

function Welcome(): ReactNode {
  const navigate = useNavigate()
  return (
    <Card>
      <EmptyState
        icon={<Wallet className="h-5 w-5" />}
        title="Bem-vindo ao seu controle financeiro"
        description="Comece cadastrando onde está o seu dinheiro: contas bancárias, carteira digital, dinheiro em espécie e VA/VR. Depois registre receitas, despesas e cartões, e este painel se monta sozinho."
        action={
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => navigate('/contas')}>
            Cadastrar primeira conta
          </Button>
        }
      />
    </Card>
  )
}

function Content({ d, history }: { d: Dashboard; history: PatrimonyPoint[] }): ReactNode {
  const money = useMoney()
  const navigate = useNavigate()
  const [c1, c2] = useSeriesColors()
  const s = d.summary
  const series = [
    { key: 'incomeCents', label: 'Receitas', color: c1! },
    { key: 'expenseCents', label: 'Despesas', color: c2! }
  ]
  const alerts = d.budget.categories.filter((c) => c.state === 'alerta' || c.state === 'estourado')

  return (
    <>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <StatCard label="Dinheiro disponível" value={money(d.patrimony.cashCents)} tone="info" icon={<Wallet className="h-4 w-4" />} hint="Bancos + dinheiro físico" />
        <StatCard label="Receitas do mês" value={money(s.incomeCents)} tone="positive" icon={<ArrowUpCircle className="h-4 w-4" />} />
        <StatCard
          label="Despesas do mês"
          value={money(s.expenseCents)}
          tone="negative"
          icon={<ArrowDownCircle className="h-4 w-4" />}
          hint={s.cardExpenseCents > 0 ? `${money(s.cardExpenseCents)} no cartão` : undefined}
        />
        <StatCard
          label="Saldo do mês"
          value={money(s.balanceCents)}
          tone={s.balanceCents > 0 ? 'positive' : s.balanceCents < 0 ? 'negative' : 'neutral'}
          icon={<Scale className="h-4 w-4" />}
          hint={s.debtPaymentCents > 0 ? `Inclui ${money(s.debtPaymentCents)} pagos em dívidas` : 'Receitas − despesas'}
        />
        <StatCard
          label="Patrimônio líquido"
          value={money(d.patrimony.netWorthCents)}
          tone={d.patrimony.netWorthCents > 0 ? 'positive' : d.patrimony.netWorthCents < 0 ? 'negative' : 'neutral'}
          icon={<Landmark className="h-4 w-4" />}
          hint={`Dívidas e cartões: ${money(d.patrimony.liabilitiesCents)}`}
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Receitas × despesas" description="Últimos 6 meses. Despesas incluem as parcelas de cartão do mês." action={<Legend series={series} />} />
          <div className="px-3 pb-3">
            <MonthBars data={d.months} series={series} label="Receitas e despesas dos últimos seis meses" height={240} />
          </div>
          <TableToggle>
            <MonthTable
              data={d.months}
              columns={[
                { key: 'incomeCents', label: 'Receitas' },
                { key: 'expenseCents', label: 'Despesas' },
                { key: 'balanceCents', label: 'Saldo', strong: true }
              ]}
            />
          </TableToggle>
        </Card>

        <Card>
          <CardHeader
            title="Próximos vencimentos"
            description="Atrasados e próximos 30 dias"
          />
          <Upcoming items={d.upcoming} />
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card>
          <CardHeader title="Maiores gastos do mês" description="Dinheiro + cartão, por categoria" />
          <div className="px-5 pb-5">
            <RankedBars
              items={d.topCategories.map((c) => ({ key: c.categoryId, label: c.name, totalCents: c.totalCents, percent: c.percent }))}
              empty="Nenhuma despesa neste mês."
            />
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Planejamento do mês"
            action={
              <Button size="sm" variant="secondary" icon={<Target className="h-3.5 w-3.5" />} onClick={() => navigate('/planejamento')}>
                {d.budget.exists ? 'Abrir' : 'Planejar'}
              </Button>
            }
          />
          <div className="space-y-4 px-5 pb-5">
            {!d.budget.exists ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">Sem planejamento para este mês. Defina um limite de gastos e metas para acompanhar aqui.</p>
            ) : (
              <>
                {d.budget.totalLimitCents != null && d.budget.totalState && (
                  <div>
                    <div className="mb-1.5 flex items-baseline justify-between text-sm">
                      <StateLabel state={d.budget.totalState} />
                      <span className="tabular-nums">
                        {money(d.budget.spentCents)} <span className="text-slate-500 dark:text-slate-400">/ {money(d.budget.totalLimitCents)}</span>
                      </span>
                    </div>
                    <Meter value={d.budget.spentCents} max={d.budget.totalLimitCents} state={d.budget.totalState} marker={d.budget.elapsed} label="Limite total do mês" />
                  </div>
                )}
                {alerts.length > 0 ? (
                  <ul className="space-y-2">
                    {alerts.slice(0, 4).map((c) => (
                      <li key={c.categoryId} className="flex items-center justify-between gap-2 text-sm">
                        <span className="min-w-0 truncate">{c.name}</span>
                        <span className="flex shrink-0 items-center gap-2 tabular-nums">
                          {c.state && <StateLabel state={c.state} compact />}
                          {Math.round(c.percent ?? 0)}%
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-slate-500 dark:text-slate-400">Nenhuma categoria perto do limite.</p>
                )}
                {d.budget.savingsGoalCents != null && (
                  <div>
                    <div className="mb-1.5 flex justify-between text-sm">
                      <span>Economia</span>
                      <span className="tabular-nums">
                        {money(d.budget.savedCents)} <span className="text-slate-500 dark:text-slate-400">/ {money(d.budget.savingsGoalCents)}</span>
                      </span>
                    </div>
                    <Meter value={Math.max(0, d.budget.savedCents)} max={d.budget.savingsGoalCents} tone="goal" label="Meta de economia" />
                  </div>
                )}
              </>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Benefícios e dívidas" />
          <div className="space-y-3 px-5 pb-5 text-sm">
            {d.benefits.length === 0 && <p className="text-slate-500 dark:text-slate-400">Nenhum VA/VR cadastrado.</p>}
            {d.benefits.map((b) => (
              <div key={b.accountId} className="flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <Ticket className="h-4 w-4 shrink-0 text-beneficio" aria-hidden />
                  <span className="truncate">{b.name}</span>
                  {b.creditDue && <Badge tone="amber">Crédito do mês?</Badge>}
                </span>
                <span className="text-right tabular-nums">
                  <span className="font-medium text-beneficio">{money(b.balanceCents)}</span>
                  <span className="block text-xs text-slate-500 dark:text-slate-400">usou {money(b.monthConsumptionCents)} no mês</span>
                </span>
              </div>
            ))}
            <div className="space-y-1.5 border-t border-slate-100 pt-3 dark:border-slate-800">
              <Line label="Dívidas em aberto" value={money(d.patrimony.debtsCents)} onClick={() => navigate('/dividas')} />
              <Line label="Cartões a pagar" value={money(d.patrimony.cardsCents)} onClick={() => navigate('/cartoes')} />
              <Line label="Investimentos" value={money(d.patrimony.investmentsCents)} onClick={() => navigate('/investimentos')} />
            </div>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="Evolução do patrimônio líquido" description="Últimos 12 meses, no fim de cada mês." />
        <div className="px-3 pb-3">
          <NetWorthChart points={history} />
        </div>
      </Card>
    </>
  )
}

function Line({ label, value, onClick }: { label: string; value: string; onClick: () => void }): ReactNode {
  return (
    <button type="button" onClick={onClick} className="flex w-full justify-between rounded text-left hover:text-blue-600 dark:hover:text-blue-400">
      <span className="text-slate-500 dark:text-slate-400">{label}</span>
      <span className="tabular-nums">{value}</span>
    </button>
  )
}

function Upcoming({ items }: { items: UpcomingItem[] }): ReactNode {
  const money = useMoney()
  const navigate = useNavigate()
  if (items.length === 0) {
    return <p className="px-5 pb-5 text-sm text-slate-500 dark:text-slate-400">Nada pendente nos próximos 30 dias.</p>
  }
  const today = todayIso()
  return (
    <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto pb-2 dark:divide-slate-800">
      {items.slice(0, 12).map((it) => (
        <li key={it.key}>
          <button
            type="button"
            className="flex w-full items-center gap-3 px-5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40"
            onClick={() => navigate(it.kind === 'fatura' ? '/cartoes' : '/lancamentos?status=pendente')}
          >
            <span className={cn('shrink-0', it.overdue ? 'text-despesa' : 'text-slate-400')} aria-hidden>
              {it.kind === 'fatura' ? <CreditCard className="h-4 w-4" /> : it.overdue ? <AlertCircle className="h-4 w-4" /> : <CalendarClock className="h-4 w-4" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{it.description}</span>
              <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                {it.overdue ? <span className="font-medium text-despesa">Atrasado · </span> : it.date === today ? 'Hoje · ' : ''}
                {formatDateBR(it.date)}
                {it.detail ? ` · ${it.detail}` : ''}
              </span>
            </span>
            <span className={cn('shrink-0 text-sm font-semibold tabular-nums', it.kind === 'receita' ? 'text-receita' : 'text-despesa')}>
              {it.kind === 'receita' ? '+' : '−'} {money(it.amountCents)}
            </span>
          </button>
        </li>
      ))}
    </ul>
  )
}
