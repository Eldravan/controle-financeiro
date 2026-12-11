import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { todayIso } from '@shared/date'
import type { AccountView, MovementRow } from '@shared/schemas/finance'
import { call } from '@renderer/lib/api'
import { notifyDataChanged } from '@renderer/lib/data'
import { useMoney } from '@renderer/hooks/useMoney'
import { Modal } from '@renderer/components/ui/Modal'
import { Button } from '@renderer/components/ui/Button'
import { DateInput, Field, Select } from '@renderer/components/ui/Form'
import { ErrorBox } from '@renderer/components/ui/Misc'
import { useToast } from '@renderer/components/ui/Toast'

type PendingRow = Extract<MovementRow, { source: 'transacao' }>

/** Efetiva um lançamento pendente: escolhe a conta e a data do pagamento/recebimento. */
export function SettleModal({ row, onClose }: { row: PendingRow | null; onClose: () => void }): ReactNode {
  const title = row?.kind === 'receita' ? 'Confirmar recebimento' : 'Confirmar pagamento'
  return (
    <Modal open={row !== null} onClose={onClose} title={title} width="max-w-md">
      {row && <SettleForm row={row} onDone={onClose} />}
    </Modal>
  )
}

function SettleForm({ row, onDone }: { row: PendingRow; onDone: () => void }): ReactNode {
  const toast = useToast()
  const money = useMoney()
  const [accounts, setAccounts] = useState<AccountView[]>([])
  const [accountId, setAccountId] = useState<number | ''>(row.account?.id ?? '')
  const [date, setDate] = useState(todayIso())
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    call('accounts:list').then(setAccounts, (e: Error) => setError(e.message))
  }, [])

  const usable = accounts.filter((a) => !a.archived && (row.kind === 'despesa' || a.nature === 'convencional'))

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (accountId === '') return setError('Selecione a conta.')
    setSaving(true)
    setError(null)
    try {
      await call('transactions:settle', { id: row.id, accountId, date })
      toast.success(row.kind === 'receita' ? 'Recebimento confirmado.' : 'Pagamento confirmado.')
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
        <strong>{row.description}</strong> · {money(row.amountCents)}
      </p>
      <Field label={row.kind === 'receita' ? 'Recebido em' : 'Pago com'}>
        {(id) => (
          <Select id={id} autoFocus value={accountId} onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : '')}>
            <option value="">Selecione…</option>
            {usable.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {money(a.balanceCents)}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <Field label={row.kind === 'receita' ? 'Data do recebimento' : 'Data do pagamento'}>
        {(id) => <DateInput id={id} value={date} onChange={setDate} />}
      </Field>
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={saving}>
          Confirmar
        </Button>
      </div>
    </form>
  )
}
