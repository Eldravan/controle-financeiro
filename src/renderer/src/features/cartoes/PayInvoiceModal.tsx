import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { formatMonthLabel, todayIso } from '@shared/date'
import type { CardView, InvoiceView } from '@shared/schemas/cards'
import type { AccountView } from '@shared/schemas/finance'
import { call } from '@renderer/lib/api'
import { notifyDataChanged } from '@renderer/lib/data'
import { useMoney } from '@renderer/hooks/useMoney'
import { Modal } from '@renderer/components/ui/Modal'
import { Button } from '@renderer/components/ui/Button'
import { DateInput, Field, MoneyInput, Select } from '@renderer/components/ui/Form'
import { ErrorBox } from '@renderer/components/ui/Misc'
import { useToast } from '@renderer/components/ui/Toast'

export interface PayTarget {
  card: CardView
  invoice: InvoiceView
}

/** Pagamento de fatura: tira dinheiro da conta e só liquida a fatura (não gera nova despesa). */
export function PayInvoiceModal({ target, onClose }: { target: PayTarget | null; onClose: () => void }): ReactNode {
  return (
    <Modal open={target !== null} onClose={onClose} title="Pagar fatura" width="max-w-md">
      {target && <PayForm target={target} onDone={onClose} />}
    </Modal>
  )
}

const LAST = 'cf:ultimo:fatura'

function PayForm({ target, onDone }: { target: PayTarget; onDone: () => void }): ReactNode {
  const toast = useToast()
  const money = useMoney()
  const { card, invoice } = target
  const [accounts, setAccounts] = useState<AccountView[]>([])
  const [accountId, setAccountId] = useState<number | ''>(Number(localStorage.getItem(LAST)) || '')
  const [amount, setAmount] = useState(invoice.remainingCents)
  const [date, setDate] = useState(todayIso())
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

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (accountId === '') return setError('Selecione a conta de onde sai o pagamento.')
    setSaving(true)
    setError(null)
    try {
      await call('invoices:pay', { invoiceId: invoice.id, accountId, amountCents: amount, date })
      localStorage.setItem(LAST, String(accountId))
      toast.success(amount === invoice.remainingCents ? 'Fatura paga.' : 'Pagamento parcial registrado.')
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
        Fatura de <strong>{formatMonthLabel(invoice.referenceMonth).toLowerCase()}</strong> · {card.name}
        <div className="mt-1 flex justify-between tabular-nums">
          <span>Total {money(invoice.totalCents)}</span>
          <span>
            Restante <strong>{money(invoice.remainingCents)}</strong>
          </span>
        </div>
      </div>
      <Field label="Pagar com">
        {(id) => (
          <Select id={id} value={accountId} onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : '')}>
            <option value="">Selecione…</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {money(a.balanceCents)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Valor pago" hint={amount < invoice.remainingCents ? 'Pagamento parcial' : undefined}>
          {(id) => <MoneyInput id={id} value={amount} onChange={setAmount} />}
        </Field>
        <Field label="Data do pagamento">{(id) => <DateInput id={id} value={date} onChange={setDate} />}</Field>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        O pagamento sai da conta e libera o limite, mas não conta como nova despesa: as compras já foram contadas na fatura.
      </p>
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={saving || amount <= 0}>
          {saving ? 'Salvando…' : 'Confirmar pagamento'}
        </Button>
      </div>
    </form>
  )
}
