import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import type { CategoryKind } from '@shared/domain'
import type { CategorySpending, CategoryView } from '@shared/schemas/finance'
import { percentOf } from '@shared/money'
import { call } from '@renderer/lib/api'
import { notifyDataChanged, useData } from '@renderer/lib/data'
import { CategoryIcon } from '@renderer/lib/categoryIcons'
import { useMoney } from '@renderer/hooks/useMoney'
import { useFinancialMonth } from '@renderer/hooks/useFinancialMonth'
import { Button, IconButton } from '@renderer/components/ui/Button'
import { Card, CardHeader } from '@renderer/components/ui/Card'
import { Badge, ErrorBox, MonthNavigator } from '@renderer/components/ui/Misc'
import { useConfirm } from '@renderer/components/ui/ConfirmDialog'
import { useToast } from '@renderer/components/ui/Toast'
import { CategoryFormModal } from './CategoryFormModal'

export function CategoriesPage(): ReactNode {
  const money = useMoney()
  const confirm = useConfirm()
  const toast = useToast()
  const navigate = useNavigate()
  const { month, setMonth, period } = useFinancialMonth()
  const { data, error } = useData(() => Promise.all([call('categories:list'), call('categories:spending', period)]), [period])
  const [form, setForm] = useState<{ category?: CategoryView; kind: CategoryKind } | null>(null)

  if (error) return <ErrorBox message={error} />
  if (!data) return null
  const [categories, spending] = data
  const spendingOf = (id: number): CategorySpending | undefined => spending.find((s) => s.categoryId === id)
  const totalSpent = spending.reduce((s, x) => s + x.totalCents, 0)

  const remove = async (c: CategoryView): Promise<void> => {
    const ok = await confirm({
      title: 'Excluir categoria',
      message: (
        <>
          Excluir a categoria <strong>{c.name}</strong>?
        </>
      ),
      confirmLabel: 'Excluir',
      danger: true
    })
    if (!ok) return
    try {
      await call('categories:delete', { id: c.id })
      toast.success('Categoria excluída.')
      notifyDataChanged()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const row = (c: CategoryView, showSpending: boolean): ReactNode => {
    const sp = spendingOf(c.id)
    return (
      <li key={c.id} className="flex items-center gap-3 px-5 py-3">
        <CategoryIcon icon={c.icon} color={c.color} />
        <div className="min-w-28 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium">{c.name}</span>
            {c.food && <Badge tone="amber">Alimentação</Badge>}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {c.usageCount === 0 ? 'Sem uso' : `${c.usageCount} ${c.usageCount === 1 ? 'registro' : 'registros'}`}
          </div>
        </div>
        {showSpending && sp && (
          <button
            type="button"
            className="text-right hover:underline"
            title="Ver lançamentos"
            onClick={() => navigate(`/lancamentos?categoria=${c.id}`)}
          >
            <div className="text-sm font-semibold text-despesa tabular-nums">{money(sp.totalCents)}</div>
            {(sp.benefitCents > 0 || sp.cardCents > 0) && (
              <div className="text-xs whitespace-nowrap text-slate-500 tabular-nums dark:text-slate-400">
                {spendingBreakdown(sp, money)}
              </div>
            )}
          </button>
        )}
        <div className="flex items-center gap-0.5">
          <IconButton label="Editar" onClick={() => setForm({ category: c, kind: c.kind })}>
            <Pencil className="h-4 w-4" />
          </IconButton>
          <IconButton
            label={c.usageCount > 0 ? 'Categoria em uso: não pode ser excluída' : 'Excluir'}
            disabled={c.usageCount > 0}
            className="hover:text-red-600 disabled:opacity-30 disabled:hover:bg-transparent"
            onClick={() => void remove(c)}
          >
            <Trash2 className="h-4 w-4" />
          </IconButton>
        </div>
      </li>
    )
  }

  const expenses = categories.filter((c) => c.kind === 'despesa')
  const incomes = categories.filter((c) => c.kind === 'receita')
  // Categorias com gasto no mês primeiro, do maior para o menor.
  const sortedExpenses = [...expenses].sort((a, b) => (spendingOf(b.id)?.totalCents ?? 0) - (spendingOf(a.id)?.totalCents ?? 0))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonthNavigator month={month} onChange={setMonth} period={period} />
        <Button icon={<Plus className="h-4 w-4" />} onClick={() => setForm({ kind: 'despesa' })}>
          Nova categoria
        </Button>
      </div>

      {spending.length > 0 && (
        <Card className="p-5">
          <div className="mb-3 flex items-baseline justify-between">
            <span className="text-sm font-medium">Despesas por categoria no mês</span>
            <span className="text-sm font-semibold text-despesa tabular-nums">{money(totalSpent)}</span>
          </div>
          <div className="flex h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            {spending.map((s) => {
              const c = categories.find((x) => x.id === s.categoryId)
              return (
                <div
                  key={s.categoryId}
                  style={{ width: `${percentOf(s.totalCents, totalSpent)}%`, backgroundColor: c?.color }}
                  title={`${c?.name}: ${percentOf(s.totalCents, totalSpent)}%`}
                />
              )
            })}
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Inclui parcelas de cartão (no mês de vencimento da fatura) e consumo com VA/VR, indicados em cada categoria.</p>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title={`Despesas (${expenses.length})`} />
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">{sortedExpenses.map((c) => row(c, true))}</ul>
        </Card>
        <Card className="self-start">
          <CardHeader
            title={`Receitas (${incomes.length})`}
            action={
              <Button size="sm" variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => setForm({ kind: 'receita' })}>
                Nova
              </Button>
            }
          />
          <ul className="divide-y divide-slate-100 dark:divide-slate-800">{incomes.map((c) => row(c, false))}</ul>
        </Card>
      </div>

      <CategoryFormModal state={form} onClose={() => setForm(null)} />
    </div>
  )
}

/** Ex.: "R$ 30,00 no cartão · R$ 10,00 VA/VR" ou "no cartão" quando é tudo de uma origem. */
function spendingBreakdown(sp: CategorySpending, money: (c: number) => string): string {
  const parts = [
    sp.cardCents > 0 ? { cents: sp.cardCents, label: 'no cartão' } : null,
    sp.benefitCents > 0 ? { cents: sp.benefitCents, label: 'com VA/VR' } : null
  ].filter((p): p is { cents: number; label: string } => p !== null)
  if (parts.length === 1 && parts[0]!.cents === sp.totalCents) return parts[0]!.label === 'no cartão' ? 'tudo no cartão' : 'pago com VA/VR'
  return parts.map((p) => `${money(p.cents)} ${p.label}`).join(' · ')
}
