import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import type { BudgetView } from '@shared/schemas/planning'
import type { CategoryView } from '@shared/schemas/finance'
import { addMonths, formatMonthLabel } from '@shared/date'
import { call } from '@renderer/lib/api'
import { notifyDataChanged, useData } from '@renderer/lib/data'
import { useMoney } from '@renderer/hooks/useMoney'
import { CategoryIcon } from '@renderer/lib/categoryIcons'
import { Modal } from '@renderer/components/ui/Modal'
import { Button } from '@renderer/components/ui/Button'
import { Field, MoneyInput } from '@renderer/components/ui/Form'
import { ErrorBox } from '@renderer/components/ui/Misc'
import { useToast } from '@renderer/components/ui/Toast'

export function BudgetFormModal({ budget, onClose }: { budget: BudgetView | null; onClose: () => void }): ReactNode {
  return (
    <Modal open={budget !== null} onClose={onClose} title={budget ? `Planejamento de ${formatMonthLabel(budget.month)}` : ''} width="max-w-2xl">
      {budget && <BudgetForm budget={budget} onDone={onClose} />}
    </Modal>
  )
}

function BudgetForm({ budget, onDone }: { budget: BudgetView; onDone: () => void }): ReactNode {
  const toast = useToast()
  const money = useMoney()
  const { data } = useData(() => Promise.all([call('categories:list'), call('budget:get', { month: addMonths(budget.month, -1) })]), [budget.month])
  const [total, setTotal] = useState(budget.totalLimitCents ?? 0)
  const [savings, setSavings] = useState(budget.savingsGoalCents ?? 0)
  const [investment, setInvestment] = useState(budget.investmentGoalCents ?? 0)
  const [limits, setLimits] = useState<Record<number, number>>(() =>
    Object.fromEntries(budget.categories.filter((c) => c.limitCents != null).map((c) => [c.categoryId, c.limitCents!]))
  )
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const categories: CategoryView[] = useMemo(() => {
    if (!data) return []
    const prevSpent = new Map(data[1].categories.map((c) => [c.categoryId, c.spentCents]))
    const nowSpent = new Map(budget.categories.map((c) => [c.categoryId, c.spentCents]))
    const score = (id: number): number => (limits[id] ? 1e15 : 0) + (prevSpent.get(id) ?? 0) + (nowSpent.get(id) ?? 0)
    return data[0].filter((c) => c.kind === 'despesa').sort((a, b) => score(b.id) - score(a.id))
    // A ordem é calculada só na abertura para os campos não pularem enquanto se digita.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data])

  const prevSpent = new Map((data?.[1].categories ?? []).map((c) => [c.categoryId, c.spentCents]))
  const sumLimits = Object.values(limits).reduce((s, v) => s + v, 0)
  const overTotal = total > 0 && sumLimits > total

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await call('budget:save', {
        month: budget.month,
        totalLimitCents: total > 0 ? total : null,
        savingsGoalCents: savings > 0 ? savings : null,
        investmentGoalCents: investment > 0 ? investment : null,
        categoryLimits: Object.entries(limits)
          .filter(([, v]) => v > 0)
          .map(([id, v]) => ({ categoryId: Number(id), limitCents: v }))
      })
      toast.success('Planejamento salvo.')
      notifyDataChanged()
      onDone()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-5">
      {error && <ErrorBox message={error} />}
      <div className="grid grid-cols-3 gap-3">
        <Field label="Limite de gastos do mês">{(id) => <MoneyInput id={id} autoFocus value={total} onChange={setTotal} />}</Field>
        <Field label="Meta de economia">{(id) => <MoneyInput id={id} value={savings} onChange={setSavings} />}</Field>
        <Field label="Meta de investimento">{(id) => <MoneyInput id={id} value={investment} onChange={setInvestment} />}</Field>
      </div>
      <p className="-mt-2 text-xs text-slate-500 dark:text-slate-400">
        Deixe em R$ 0,00 o que não quiser definir. Economia = receitas − despesas − pagamentos de dívidas. Investimento = aplicações − resgates.
      </p>

      <div>
        <div className="mb-2 flex items-baseline justify-between">
          <h3 className="text-sm font-semibold">Limites por categoria</h3>
          <span className={overTotal ? 'text-xs font-medium text-despesa tabular-nums' : 'text-xs text-slate-500 tabular-nums dark:text-slate-400'}>
            Soma: {money(sumLimits)}
            {total > 0 && ` de ${money(total)}`}
          </span>
        </div>
        <div className="max-h-[42vh] divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {categories.map((c) => (
            <div key={c.id} className="flex items-center gap-3 px-3 py-2">
              <CategoryIcon icon={c.icon} color={c.color} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm">{c.name}</div>
                {(prevSpent.get(c.id) ?? 0) > 0 && (
                  <div className="text-xs text-slate-500 tabular-nums dark:text-slate-400">Mês anterior: {money(prevSpent.get(c.id)!)}</div>
                )}
              </div>
              <div className="w-40">
                <MoneyInput
                  aria-label={`Limite para ${c.name}`}
                  value={limits[c.id] ?? 0}
                  onChange={(v) => setLimits((l) => ({ ...l, [c.id]: v }))}
                />
              </div>
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Os limites contam gastos com dinheiro e cartão. O consumo com VA/VR aparece à parte.</p>
      </div>

      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={saving || overTotal}>
          {saving ? 'Salvando…' : 'Salvar planejamento'}
        </Button>
      </div>
    </form>
  )
}

