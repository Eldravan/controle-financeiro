import { useState, type FormEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ChevronDown,
  CreditCard,
  HandCoins,
  Landmark,
  Pencil,
  Plus,
  RefreshCw,
  Scale,
  Trash2,
  TrendingDown,
  Wallet
} from 'lucide-react'
import { formatDateBR, todayIso } from '@shared/date'
import type { DebtView } from '@shared/schemas/debts'
import { call } from '@renderer/lib/api'
import { cn } from '@renderer/lib/cn'
import { notifyDataChanged, useData } from '@renderer/lib/data'
import { useMoney } from '@renderer/hooks/useMoney'
import { Button, IconButton } from '@renderer/components/ui/Button'
import { Card } from '@renderer/components/ui/Card'
import { DateInput, Field, MoneyInput } from '@renderer/components/ui/Form'
import { Badge, EmptyState, ErrorBox, StatCard } from '@renderer/components/ui/Misc'
import { Modal } from '@renderer/components/ui/Modal'
import { useConfirm } from '@renderer/components/ui/ConfirmDialog'
import { useToast } from '@renderer/components/ui/Toast'
import { DebtFormModal } from './DebtFormModal'
import { DebtPaymentModal } from './DebtPaymentModal'

const STATUS: Record<DebtView['status'], { label: string; tone: 'blue' | 'amber' | 'green' }> = {
  ativa: { label: 'Ativa', tone: 'blue' },
  renegociada: { label: 'Renegociada', tone: 'amber' },
  quitada: { label: 'Quitada', tone: 'green' }
}

export function DebtsPage(): ReactNode {
  const money = useMoney()
  const navigate = useNavigate()
  const { data, error } = useData(() => Promise.all([call('debts:list'), call('debts:summary')]), [])
  const [form, setForm] = useState<{ open: boolean; debt?: DebtView }>({ open: false })
  const [paying, setPaying] = useState<DebtView | null>(null)
  const [rebalancing, setRebalancing] = useState<DebtView | null>(null)

  if (error) return <ErrorBox message={error} />
  if (!data) return null
  const [debts, summary] = data
  const open = debts.filter((d) => d.status !== 'quitada')
  const paid = debts.filter((d) => d.status === 'quitada')

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Empréstimos, financiamentos e acordos. Pagamentos saem da conta e reduzem o saldo devedor.
        </p>
        <Button icon={<Plus className="h-4 w-4" />} onClick={() => setForm({ open: true })}>
          Nova dívida
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Total em dívidas" value={money(summary.totalDebtCents)} tone={summary.totalDebtCents > 0 ? 'negative' : 'neutral'} icon={<Landmark className="h-4 w-4" />} hint={`${open.length} em aberto`} />
        <button type="button" className="text-left" onClick={() => navigate('/cartoes')}>
          <StatCard
            label="Cartões a pagar"
            value={money(summary.cardsOpenCents)}
            icon={<CreditCard className="h-4 w-4" />}
            hint="Faturas e parcelas futuras"
          />
        </button>
        <StatCard
          label="Total de obrigações"
          value={money(summary.totalObligationsCents)}
          tone={summary.totalObligationsCents > 0 ? 'negative' : 'neutral'}
          icon={<Scale className="h-4 w-4" />}
          hint="Dívidas + cartões"
        />
        <StatCard
          label="Parcelas por mês"
          value={money(summary.monthlyCommitmentCents)}
          icon={<TrendingDown className="h-4 w-4" />}
          hint={`${money(summary.totalPaidCents)} já pagos pelo app`}
        />
      </div>

      {debts.length === 0 ? (
        <Card>
          <EmptyState
            icon={<HandCoins className="h-5 w-5" />}
            title="Nenhuma dívida cadastrada"
            description="Cadastre empréstimos, financiamentos ou acordos para acompanhar o saldo devedor e as parcelas."
            action={
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => setForm({ open: true })}>
                Cadastrar dívida
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {[...open, ...paid].map((d) => (
            <DebtCard
              key={d.id}
              debt={d}
              onPay={() => setPaying(d)}
              onEdit={() => setForm({ open: true, debt: d })}
              onRebalance={() => setRebalancing(d)}
            />
          ))}
        </div>
      )}

      <DebtFormModal open={form.open} debt={form.debt} onClose={() => setForm({ open: false })} />
      <DebtPaymentModal debt={paying} onClose={() => setPaying(null)} />
      <RebalanceModal debt={rebalancing} onClose={() => setRebalancing(null)} />
    </div>
  )
}

function DebtCard({ debt, onPay, onEdit, onRebalance }: { debt: DebtView; onPay: () => void; onEdit: () => void; onRebalance: () => void }): ReactNode {
  const money = useMoney()
  const confirm = useConfirm()
  const toast = useToast()
  const [showPayments, setShowPayments] = useState(false)
  const payments = useData(() => (showPayments ? call('debts:payments', { debtId: debt.id }) : Promise.resolve([])), [showPayments, debt.id])

  const base = Math.max(debt.originalAmountCents, debt.currentBalanceCents)
  const progress = base > 0 ? Math.min(100, Math.max(0, ((base - debt.currentBalanceCents) / base) * 100)) : 100
  const status = STATUS[debt.status]

  const run = async (action: () => Promise<unknown>, success: string): Promise<void> => {
    try {
      await action()
      toast.success(success)
      notifyDataChanged()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const remove = async (): Promise<void> => {
    const ok = await confirm({
      title: 'Excluir dívida',
      message:
        debt.paymentCount > 0 ? (
          <>
            Excluir <strong>{debt.name}</strong> e seus {debt.paymentCount} pagamentos? Os valores pagos voltam para as contas de origem. Esta ação não
            pode ser desfeita.
          </>
        ) : (
          <>
            Excluir <strong>{debt.name}</strong>? Esta ação não pode ser desfeita.
          </>
        ),
      confirmLabel: 'Excluir',
      danger: true
    })
    if (ok) await run(() => call('debts:delete', { id: debt.id }), 'Dívida excluída.')
  }

  const removePayment = async (id: number): Promise<void> => {
    const ok = await confirm({
      title: 'Excluir pagamento',
      message: <>Excluir este pagamento? O saldo devedor e a conta de origem serão recalculados.</>,
      confirmLabel: 'Excluir',
      danger: true
    })
    if (ok) await run(() => call('debts:deletePayment', { id }), 'Pagamento excluído.')
  }

  return (
    <Card className={cn('p-5', debt.status === 'quitada' && 'opacity-75')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="truncate font-semibold">{debt.name}</h3>
            <Badge tone={status.tone}>{status.label}</Badge>
          </div>
          <p className="truncate text-xs text-slate-500 dark:text-slate-400">
            {debt.creditor ? `${debt.creditor} · ` : ''}desde {formatDateBR(debt.contractDate)}
            {debt.dueDate ? ` · até ${formatDateBR(debt.dueDate)}` : ''}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          {debt.status !== 'quitada' && (
            <IconButton label="Atualizar saldo devedor" onClick={onRebalance}>
              <RefreshCw className="h-4 w-4" />
            </IconButton>
          )}
          <IconButton label="Editar" onClick={onEdit}>
            <Pencil className="h-4 w-4" />
          </IconButton>
          <IconButton label="Excluir" className="hover:text-red-600" onClick={() => void remove()}>
            <Trash2 className="h-4 w-4" />
          </IconButton>
        </div>
      </div>

      <div className="mt-4 flex items-end justify-between gap-3">
        <div>
          <div className="text-xs text-slate-500 dark:text-slate-400">Saldo devedor</div>
          <div className={cn('text-2xl font-semibold tabular-nums', debt.currentBalanceCents > 0 ? 'text-despesa' : 'text-receita')}>
            {money(debt.currentBalanceCents)}
          </div>
        </div>
        <div className="text-right text-xs text-slate-500 dark:text-slate-400">
          Valor original
          <div className="text-sm font-medium text-slate-700 tabular-nums dark:text-slate-200">{money(debt.originalAmountCents)}</div>
        </div>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <div className="h-full rounded-full bg-green-500" style={{ width: `${progress}%` }} />
      </div>

      <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
        <Stat label="Pago pelo app" value={money(debt.totalPaidCents)} />
        <Stat
          label="Parcelas"
          value={debt.installmentCount != null ? `${debt.paidInstallments}/${debt.installmentCount}` : '—'}
          hint={debt.installmentCents != null ? `de ${money(debt.installmentCents)}` : undefined}
        />
        <Stat
          label="Juros"
          value={debt.monthlyInterestBp != null ? `${(debt.monthlyInterestBp / 100).toFixed(2).replace('.', ',')}% a.m.` : '—'}
          hint={debt.interestPaidCents > 0 ? `${money(debt.interestPaidCents)} pagos` : undefined}
        />
      </dl>

      <div className="mt-4 flex items-center justify-between gap-2">
        <button
          type="button"
          className="flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-700 disabled:opacity-50 dark:text-slate-400 dark:hover:text-slate-200"
          onClick={() => setShowPayments((v) => !v)}
          disabled={debt.paymentCount === 0}
          aria-expanded={showPayments}
        >
          <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', showPayments && 'rotate-180')} />
          {debt.paymentCount === 0 ? 'Nenhum pagamento registrado' : `${debt.paymentCount} ${debt.paymentCount === 1 ? 'pagamento' : 'pagamentos'}`}
        </button>
        {debt.status !== 'quitada' && (
          <Button size="sm" icon={<Wallet className="h-4 w-4" />} onClick={onPay}>
            Registrar pagamento
          </Button>
        )}
      </div>

      {showPayments && payments.data && (
        <ul className="mt-3 space-y-1 border-t border-slate-100 pt-3 dark:border-slate-800">
          {payments.data.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 truncate">
                {formatDateBR(p.date)} · {p.accountName ?? 'fora do app'}
                {p.installmentNumber != null && <span className="text-slate-500"> · parcela {p.installmentNumber}</span>}
              </span>
              <span className="flex shrink-0 items-center gap-1">
                <span className="font-medium tabular-nums">{money(p.amountCents)}</span>
                {p.amountCents > p.principalCents && (
                  <span className="text-xs text-slate-500" title="Juros e encargos">
                    ({money(p.amountCents - p.principalCents)} juros)
                  </span>
                )}
                <IconButton label="Excluir pagamento" className="hover:text-red-600" onClick={() => void removePayment(p.id)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </IconButton>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }): ReactNode {
  return (
    <div className="rounded-lg bg-slate-50 px-2.5 py-2 dark:bg-slate-800/50">
      <dt className="text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium tabular-nums">{value}</dd>
      {hint && <dd className="text-slate-500 dark:text-slate-400">{hint}</dd>}
    </div>
  )
}

/** Informar o saldo devedor real (ex.: extrato do banco com juros). */
function RebalanceModal({ debt, onClose }: { debt: DebtView | null; onClose: () => void }): ReactNode {
  return (
    <Modal open={debt !== null} onClose={onClose} title="Atualizar saldo devedor" width="max-w-md">
      {debt && <RebalanceForm debt={debt} onDone={onClose} />}
    </Modal>
  )
}

function RebalanceForm({ debt, onDone }: { debt: DebtView; onDone: () => void }): ReactNode {
  const toast = useToast()
  const money = useMoney()
  const [value, setValue] = useState(debt.currentBalanceCents)
  const [date, setDate] = useState(todayIso())
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await call('debts:setBalance', { id: debt.id, balanceCents: value, date })
      toast.success('Saldo devedor atualizado.')
      notifyDataChanged()
      onDone()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-4">
      {error && <ErrorBox message={error} />}
      <p className="text-sm">
        Saldo calculado para <strong>{debt.name}</strong>: <span className="font-semibold tabular-nums">{money(debt.currentBalanceCents)}</span>
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Saldo devedor real">{(id) => <MoneyInput id={id} value={value} onChange={setValue} />}</Field>
        <Field label="Data">{(id) => <DateInput id={id} value={date} onChange={setDate} />}</Field>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        Use quando o credor informar um valor diferente (juros, multa, desconto). Os próximos pagamentos abatem a partir deste valor. Não mexe em
        nenhuma conta.
      </p>
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={saving || value === debt.currentBalanceCents}>
          {saving ? 'Salvando…' : 'Atualizar'}
        </Button>
      </div>
    </form>
  )
}
