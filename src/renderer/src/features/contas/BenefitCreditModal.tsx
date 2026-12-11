import { useState, type FormEvent, type ReactNode } from 'react'
import { clampDay, parseMonthKey, monthKeyOf, todayIso } from '@shared/date'
import type { AccountView } from '@shared/schemas/finance'
import { call } from '@renderer/lib/api'
import { notifyDataChanged } from '@renderer/lib/data'
import { Modal } from '@renderer/components/ui/Modal'
import { Button } from '@renderer/components/ui/Button'
import { DateInput, Field, MoneyInput, TextInput } from '@renderer/components/ui/Form'
import { ErrorBox } from '@renderer/components/ui/Misc'
import { useToast } from '@renderer/components/ui/Toast'

export interface BenefitCreditTarget {
  account: AccountView
  /** Crédito existente para edição. */
  edit?: { id: number; amountCents: number; date: string; description: string }
}

/** Registra a recarga mensal de VA/VR. Não é receita nem salário. */
export function BenefitCreditModal({ target, onClose }: { target: BenefitCreditTarget | null; onClose: () => void }): ReactNode {
  return (
    <Modal open={target !== null} onClose={onClose} title={target?.edit ? 'Editar crédito do benefício' : 'Registrar crédito do benefício'} width="max-w-md">
      {target && <CreditForm target={target} onDone={onClose} />}
    </Modal>
  )
}

function defaultDate(account: AccountView): string {
  const today = todayIso()
  if (!account.creditDay) return today
  const { year, month } = parseMonthKey(monthKeyOf(today))
  const day = clampDay(year, month, account.creditDay)
  return day <= today && day >= account.initialBalanceDate ? day : today
}

function CreditForm({ target, onDone }: { target: BenefitCreditTarget; onDone: () => void }): ReactNode {
  const { account, edit } = target
  const toast = useToast()
  const [amount, setAmount] = useState(edit?.amountCents ?? account.monthlyCreditCents ?? 0)
  const [date, setDate] = useState(edit?.date ?? defaultDate(account))
  const [description, setDescription] = useState(edit?.description ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (amount <= 0) return setError('Informe um valor maior que zero.')
    setSaving(true)
    setError(null)
    const data = { accountId: account.id, amountCents: amount, date, description: description || null }
    try {
      if (edit) await call('benefits:updateCredit', { id: edit.id, data })
      else await call('benefits:credit', data)
      toast.success('Crédito registrado.')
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
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Crédito em <strong>{account.name}</strong>. Não é contado como receita nem salário.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Valor creditado">{(id) => <MoneyInput id={id} autoFocus value={amount} onChange={setAmount} />}</Field>
        <Field label="Data do crédito">{(id) => <DateInput id={id} value={date} onChange={setDate} />}</Field>
      </div>
      <Field label="Descrição (opcional)">
        {(id) => <TextInput id={id} value={description} maxLength={120} onChange={(e) => setDescription(e.target.value)} placeholder="Crédito mensal" />}
      </Field>
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={saving}>
          Salvar
        </Button>
      </div>
    </form>
  )
}
