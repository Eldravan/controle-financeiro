import { useState, type ReactNode } from 'react'
import { Copy, PiggyBank, Plus, Target, Trash2, TrendingUp, Wallet } from 'lucide-react'
import { formatDateBR, formatMonthLabel, todayIso } from '@shared/date'
import type { BudgetCategoryView, BudgetView } from '@shared/schemas/planning'
import { call } from '@renderer/lib/api'
import { notifyDataChanged, useData } from '@renderer/lib/data'
import { useMoney } from '@renderer/hooks/useMoney'
import { useFinancialMonth } from '@renderer/hooks/useFinancialMonth'
import { CategoryIcon } from '@renderer/lib/categoryIcons'
import { Button } from '@renderer/components/ui/Button'
import { Card, CardHeader } from '@renderer/components/ui/Card'
import { EmptyState, ErrorBox, MonthNavigator, StatCard } from '@renderer/components/ui/Misc'
import { Meter, StateLabel } from '@renderer/components/ui/Meter'
import { useConfirm } from '@renderer/components/ui/ConfirmDialog'
import { useToast } from '@renderer/components/ui/Toast'
import { BudgetFormModal } from './BudgetFormModal'

const pct = (v: number): string => `${Math.round(v)}%`

export function PlanningPage(): ReactNode {
  const money = useMoney()
  const toast = useToast()
  const confirm = useConfirm()
  const { month, setMonth, period } = useFinancialMonth()
  const { data: budget, error } = useData(() => call('budget:get', { month }), [month])
  const [editing, setEditing] = useState<BudgetView | null>(null)

  if (error) return <ErrorBox message={error} />
  if (!budget) return null

  const copy = async (): Promise<void> => {
    if (
      budget.exists &&
      !(await confirm({ title: 'Copiar do mês anterior', message: 'Substituir os limites e metas deste mês pelos do mês anterior?', confirmLabel: 'Substituir' }))
    )
      return
    try {
      await call('budget:copyPrevious', { month })
      toast.success('Planejamento copiado do mês anterior.')
      notifyDataChanged()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const remove = async (): Promise<void> => {
    const ok = await confirm({
      title: 'Excluir planejamento',
      message: `Excluir os limites e metas de ${formatMonthLabel(month)}? Seus lançamentos não são afetados.`,
      confirmLabel: 'Excluir',
      danger: true
    })
    if (!ok) return
    await call('budget:delete', { month })
    toast.success('Planejamento excluído.')
    notifyDataChanged()
  }

  const limited = budget.categories.filter((c) => c.limitCents != null)
  const free = budget.categories.filter((c) => c.limitCents == null)
  const remaining = budget.totalLimitCents != null ? budget.totalLimitCents - budget.spentCents : null
  const daysLeft = Math.max(0, Math.round((Date.parse(`${budget.end}T00:00:00Z`) - Date.parse(`${todayClamp(budget)}T00:00:00Z`)) / 86_400_000) + 1)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonthNavigator month={month} onChange={setMonth} period={period} />
        <div className="flex gap-2">
          {budget.previousExists && (
            <Button variant="secondary" icon={<Copy className="h-4 w-4" />} onClick={() => void copy()}>
              Copiar do mês anterior
            </Button>
          )}
          {budget.exists && (
            <Button variant="secondary" icon={<Trash2 className="h-4 w-4" />} onClick={() => void remove()}>
              Excluir
            </Button>
          )}
          <Button icon={budget.exists ? <Target className="h-4 w-4" /> : <Plus className="h-4 w-4" />} onClick={() => setEditing(budget)}>
            {budget.exists ? 'Editar planejamento' : 'Criar planejamento'}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard
          label="Gasto no mês"
          value={money(budget.spentCents)}
          tone="negative"
          icon={<Wallet className="h-4 w-4" />}
          hint={budget.totalLimitCents != null ? `de ${money(budget.totalLimitCents)} planejados` : 'Dinheiro + cartão'}
        />
        <StatCard
          label={remaining != null && remaining < 0 ? 'Acima do limite' : 'Ainda pode gastar'}
          value={remaining == null ? '—' : money(Math.abs(remaining))}
          tone={remaining == null ? 'neutral' : remaining < 0 ? 'negative' : 'positive'}
          icon={<Target className="h-4 w-4" />}
          hint={
            remaining == null
              ? 'Defina um limite para o mês'
              : remaining > 0 && daysLeft > 0
                ? `≈ ${money(Math.floor(remaining / daysLeft))} por dia até ${formatDateBR(budget.end)}`
                : undefined
          }
        />
        <StatCard
          label="Sobra do mês"
          value={money(budget.savedCents)}
          tone={budget.savedCents > 0 ? 'positive' : budget.savedCents < 0 ? 'negative' : 'neutral'}
          icon={<PiggyBank className="h-4 w-4" />}
          hint="Receitas − despesas − dívidas"
        />
        <StatCard
          label="Investido no mês"
          value={money(budget.investedCents)}
          tone="info"
          icon={<TrendingUp className="h-4 w-4" />}
          hint="Aplicações − resgates"
        />
      </div>

      {!budget.exists && (
        <Card>
          <EmptyState
            icon={<Target className="h-5 w-5" />}
            title={`Sem planejamento para ${formatMonthLabel(month)}`}
            description="Defina quanto pretende gastar no mês, limites por categoria e metas de economia e investimento. O realizado é calculado pelos seus lançamentos."
            action={
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => setEditing(budget)}>
                Criar planejamento
              </Button>
            }
          />
        </Card>
      )}

      {budget.exists && (
        <div className="grid gap-5 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader title="Previsto × realizado" description="O traço na barra mostra quanto do mês já passou." />
            <div className="space-y-5 px-5 pt-1 pb-5">
              {budget.totalLimitCents != null && budget.totalState && (
                <div>
                  <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-sm font-semibold">Limite total do mês</span>
                    <span className="flex items-center gap-3 text-sm tabular-nums">
                      <StateLabel state={budget.totalState} />
                      <span>
                        <strong>{money(budget.spentCents)}</strong> de {money(budget.totalLimitCents)} ·{' '}
                        {pct(budget.totalLimitCents > 0 ? (budget.spentCents * 100) / budget.totalLimitCents : 0)}
                      </span>
                    </span>
                  </div>
                  <Meter value={budget.spentCents} max={budget.totalLimitCents} state={budget.totalState} marker={budget.elapsed} label="Limite total do mês" />
                  {budget.pendingExpenseCents > 0 && (
                    <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                      Há {money(budget.pendingExpenseCents)} em despesas pendentes neste mês que ainda não entraram no gasto.
                    </p>
                  )}
                </div>
              )}

              {limited.length > 0 ? (
                <ul className="space-y-3.5">
                  {limited.map((c) => (
                    <CategoryRow key={c.categoryId} c={c} elapsed={budget.elapsed} />
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-500 dark:text-slate-400">Nenhum limite por categoria. Use “Editar planejamento” para definir.</p>
              )}
            </div>
          </Card>

          <div className="space-y-5">
            <Card>
              <CardHeader title="Metas do mês" />
              <div className="space-y-4 px-5 pb-5">
                <Goal label="Economia" value={budget.savedCents} goal={budget.savingsGoalCents} />
                <Goal label="Investimento" value={budget.investedCents} goal={budget.investmentGoalCents} />
              </div>
            </Card>
            {(free.length > 0 || budget.benefitSpentCents > 0) && (
              <Card>
                <CardHeader title="Gastos sem limite" description="Categorias com gasto neste mês e sem limite definido." />
                <ul className="space-y-2 px-5 pb-5 text-sm">
                  {free.map((c) => (
                    <li key={c.categoryId} className="flex items-center gap-2">
                      <CategoryIcon icon={c.icon} color={c.color} size="sm" />
                      <span className="min-w-0 flex-1 truncate">{c.name}</span>
                      <span className="tabular-nums">{money(c.spentCents)}</span>
                    </li>
                  ))}
                  {budget.benefitSpentCents > 0 && (
                    <li className="flex justify-between border-t border-slate-100 pt-2 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <span>Consumo com VA/VR (fora dos limites)</span>
                      <span className="text-beneficio tabular-nums">{money(budget.benefitSpentCents)}</span>
                    </li>
                  )}
                </ul>
              </Card>
            )}
          </div>
        </div>
      )}

      <BudgetFormModal budget={editing} onClose={() => setEditing(null)} />
    </div>
  )
}

function todayClamp(b: BudgetView): string {
  const t = new Date()
  const iso = todayIso(t)
  return iso < b.start ? b.start : iso > b.end ? b.end : iso
}

function CategoryRow({ c, elapsed }: { c: BudgetCategoryView; elapsed: number }): ReactNode {
  const money = useMoney()
  const limit = c.limitCents ?? 0
  return (
    <li>
      <div className="mb-1.5 flex items-center gap-2">
        <CategoryIcon icon={c.icon} color={c.color} size="sm" />
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{c.name}</span>
        {c.state && <StateLabel state={c.state} compact />}
        <span className="text-sm tabular-nums">
          {money(c.spentCents)} <span className="text-slate-500 dark:text-slate-400">/ {money(limit)}</span>
        </span>
      </div>
      <Meter value={c.spentCents} max={limit} state={c.state} marker={elapsed} label={`Limite de ${c.name}`} />
      <div className="mt-1 flex justify-between text-xs text-slate-500 dark:text-slate-400">
        <span>{c.benefitCents > 0 ? `+ ${money(c.benefitCents)} com VA/VR` : ''}</span>
        <span className="tabular-nums">
          {c.spentCents <= limit ? `Restam ${money(limit - c.spentCents)}` : `Passou ${money(c.spentCents - limit)}`}
        </span>
      </div>
    </li>
  )
}

function Goal({ label, value, goal }: { label: string; value: number; goal: number | null }): ReactNode {
  const money = useMoney()
  if (goal == null) {
    return (
      <div className="flex justify-between text-sm">
        <span className="text-slate-500 dark:text-slate-400">{label}</span>
        <span className="text-slate-500 dark:text-slate-400">sem meta · {money(value)}</span>
      </div>
    )
  }
  const reached = value >= goal
  return (
    <div>
      <div className="mb-1.5 flex justify-between text-sm">
        <span className="font-medium">{label}</span>
        <span className="tabular-nums">
          <strong>{money(value)}</strong> <span className="text-slate-500 dark:text-slate-400">de {money(goal)}</span>
        </span>
      </div>
      <Meter value={Math.max(0, value)} max={goal} tone="goal" label={`Meta de ${label.toLowerCase()}`} />
      <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
        {reached ? 'Meta atingida.' : `Faltam ${money(goal - value)}.`}
      </div>
    </div>
  )
}
