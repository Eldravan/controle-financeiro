import { useState, type FormEvent, type ReactNode } from 'react'
import { todayIso } from '@shared/date'
import { formatBRL } from '@shared/money'
import { cannotGoNegative } from '@shared/domain'
import type { AccountView } from '@shared/schemas/finance'
import { call } from '@renderer/lib/api'
import { cn } from '@renderer/lib/cn'
import { notifyDataChanged } from '@renderer/lib/data'
import { Modal } from '@renderer/components/ui/Modal'
import { Button } from '@renderer/components/ui/Button'
import { DateInput, Field, MoneyInput, TextInput } from '@renderer/components/ui/Form'
import { ErrorBox } from '@renderer/components/ui/Misc'
import { useToast } from '@renderer/components/ui/Toast'

/** Corrige o saldo informando o valor real; a diferença vira um "ajuste" (não é receita nem despesa). */
export function AdjustBalanceModal({ account, onClose }: { account: AccountView | null; onClose: () => void }): ReactNode {
  return (
    <Modal open={account !== null} onClose={onClose} title="Ajustar saldo" width="max-w-md">
      {account && <AdjustForm account={account} onDone={onClose} />}
    </Modal>
  )
}

function AdjustForm({ account, onDone }: { account: AccountView; onDone: () => void }): ReactNode {
  const toast = useToast()
  const [target, setTarget] = useState(account.balanceCents)
  const [date, setDate] = useState(todayIso())
  const [description, setDescription] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const diff = target - account.balanceCents

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await call('accounts:adjust', { id: account.id, targetBalanceCents: target, date, description: description || null })
      toast.success('Saldo ajustado.')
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
        Saldo atual de <strong>{account.name}</strong>: <span className="font-semibold tabular-nums">{formatBRL(account.balanceCents)}</span>
      </div>
      <Field label="Saldo real hoje">
        {(id) => (
          <MoneyInput id={id} autoFocus value={target} onChange={setTarget} allowNegative={!cannotGoNegative(account.type, account.nature)} />
        )}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Data do ajuste">{(id) => <DateInput id={id} value={date} onChange={setDate} />}</Field>
        <Field label="Descrição (opcional)">
          {(id) => <TextInput id={id} value={description} maxLength={120} onChange={(e) => setDescription(e.target.value)} placeholder="Ajuste de saldo" />}
        </Field>
      </div>
      <p className="text-sm">
        Diferença:{' '}
        <span className={cn('font-semibold tabular-nums', diff > 0 ? 'text-receita' : diff < 0 ? 'text-despesa' : '')}>
          {diff > 0 ? '+' : ''}
          {formatBRL(diff)}
        </span>
        <span className="block text-xs text-slate-500 dark:text-slate-400">
          O ajuste corrige o saldo sem ser contado como receita ou despesa.
        </span>
      </p>
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={saving || diff === 0}>
          Ajustar
        </Button>
      </div>
    </form>
  )
}
