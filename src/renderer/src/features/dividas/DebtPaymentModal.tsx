import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { todayIso } from '@shared/date'
import type { DebtView } from '@shared/schemas/debts'
import type { AccountView } from '@shared/schemas/finance'
import { call } from '@renderer/lib/api'
import { notifyDataChanged } from '@renderer/lib/data'
import { useMoney } from '@renderer/hooks/useMoney'
import { Modal } from '@renderer/components/ui/Modal'
import { Button } from '@renderer/components/ui/Button'
import { Checkbox, DateInput, Field, MoneyInput, Select, TextInput } from '@renderer/components/ui/Form'
import { ErrorBox } from '@renderer/components/ui/Misc'
import { useToast } from '@renderer/components/ui/Toast'

export function DebtPaymentModal({ debt, onClose }: { debt: DebtView | null; onClose: () => void }): ReactNode {
  return (
    <Modal open={debt !== null} onClose={onClose} title="Registrar pagamento" width="max-w-md">
      {debt && <PaymentForm debt={debt} onDone={onClose} />}
    </Modal>
  )
}

const LAST = 'cf:ultimo:divida'

function PaymentForm({ debt, onDone }: { debt: DebtView; onDone: () => void }): ReactNode {
  const toast = useToast()
  const money = useMoney()
  const [accounts, setAccounts] = useState<AccountView[]>([])
  const stored = localStorage.getItem(LAST)
  const [accountId, setAccountId] = useState<number | ''>(stored === 'fora' ? '' : Number(stored) || '')
  const [outside, setOutside] = useState(stored === 'fora')
  const suggested = Math.min(debt.installmentCents ?? debt.currentBalanceCents, debt.currentBalanceCents)
  const [amount, setAmount] = useState(suggested)
  const [splitInterest, setSplitInterest] = useState(false)
  const [principal, setPrincipal] = useState(suggested)
  const [date, setDate] = useState(todayIso())
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    call('accounts:list').then(
      (list) => {
        const usable = list.filter((a) => a.nature === 'convencional' && !a.archived)
        setAccounts(usable)
        setAccountId((cur) => (usable.some((a) => a.id === cur) ? cur : ''))
      },
      (e: Error) => setError(e.message)
    )
  }, [])

  const effectivePrincipal = splitInterest ? principal : Math.min(amount, debt.currentBalanceCents)
  const after = Math.max(0, debt.currentBalanceCents - effectivePrincipal)

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (!outside && accountId === '') return setError('Selecione a conta de onde sai o pagamento.')
    setSaving(true)
    setError(null)
    try {
      await call('debts:pay', {
        debtId: debt.id,
        accountId: outside ? null : accountId === '' ? null : accountId,
        amountCents: amount,
        principalCents: splitInterest ? principal : null,
        date,
        notes: notes || null
      })
      localStorage.setItem(LAST, outside ? 'fora' : String(accountId))
      toast.success(after === 0 ? 'Pagamento registrado. Dívida quitada!' : 'Pagamento registrado.')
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
      <div className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800/50">
        <strong>{debt.name}</strong>
        <div className="mt-1 flex justify-between tabular-nums">
          <span>Saldo devedor</span>
          <span className="font-semibold">{money(debt.currentBalanceCents)}</span>
        </div>
        {debt.installmentCount != null && (
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Parcela {Math.min(debt.paidInstallments + 1, debt.installmentCount)} de {debt.installmentCount}
          </div>
        )}
      </div>
      <Field label="Pago com">
        {(id) => (
          <Select id={id} value={accountId} disabled={outside} onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : '')}>
            <option value="">Selecione…</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {money(a.balanceCents)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Checkbox checked={outside} onChange={setOutside} label="Pago fora do app (não mexe em nenhuma conta)" />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Valor pago">
          {(id) => (
            <MoneyInput
              id={id}
              value={amount}
              onChange={(v) => {
                setAmount(v)
                if (!splitInterest) setPrincipal(Math.min(v, debt.currentBalanceCents))
              }}
            />
          )}
        </Field>
        <Field label="Data">{(id) => <DateInput id={id} value={date} onChange={setDate} />}</Field>
      </div>
      <Checkbox checked={splitInterest} onChange={setSplitInterest} label="Parte do valor é juros ou encargos" />
      {splitInterest && (
        <Field label="Quanto abate do saldo devedor" hint={`Juros/encargos: ${money(Math.max(0, amount - principal))}`}>
          {(id) => <MoneyInput id={id} value={principal} onChange={setPrincipal} />}
        </Field>
      )}
      <Field label="Observação (opcional)">
        {(id) => <TextInput id={id} value={notes} maxLength={300} onChange={(e) => setNotes(e.target.value)} />}
      </Field>
      <p className="text-sm">
        Saldo devedor após o pagamento: <span className="font-semibold tabular-nums">{money(after)}</span>
      </p>
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={saving || amount <= 0}>
          {saving ? 'Salvando…' : 'Registrar pagamento'}
        </Button>
      </div>
    </form>
  )
}
