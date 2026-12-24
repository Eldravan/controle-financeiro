import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { formatMonthLabel, todayIso } from '@shared/date'
import type { CardView } from '@shared/schemas/cards'
import type { CategoryView } from '@shared/schemas/finance'
import { call } from '@renderer/lib/api'
import { notifyDataChanged } from '@renderer/lib/data'
import { Button } from '@renderer/components/ui/Button'
import { DateInput, Field, MoneyInput, Select, TextInput } from '@renderer/components/ui/Form'
import { ErrorBox } from '@renderer/components/ui/Misc'
import { Modal } from '@renderer/components/ui/Modal'
import { useToast } from '@renderer/components/ui/Toast'

export interface CreditTarget {
  card: CardView
  month: string
}

/** Estorno digitado à mão: diminui a fatura e a despesa da categoria. */
export function CreditModal({ target, onClose }: { target: CreditTarget | null; onClose: () => void }): ReactNode {
  return (
    <Modal open={target !== null} onClose={onClose} title="Lançar estorno" width="max-w-md">
      {target && <CreditForm target={target} onDone={onClose} />}
    </Modal>
  )
}

function CreditForm({ target, onDone }: { target: CreditTarget; onDone: () => void }): ReactNode {
  const toast = useToast()
  const [categories, setCategories] = useState<CategoryView[]>([])
  const [description, setDescription] = useState('')
  const [amount, setAmount] = useState(0)
  const [date, setDate] = useState(todayIso())
  const [categoryId, setCategoryId] = useState<number | ''>('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    call('categories:list').then(
      (list) => setCategories(list.filter((c) => c.kind === 'despesa')),
      (e: Error) => setError(e.message)
    )
  }, [])

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (categoryId === '') return setError('Escolha a categoria da compra que foi estornada.')
    setSaving(true)
    setError(null)
    try {
      await call('invoices:createCredit', { cardId: target.card.id, description, amountCents: amount, categoryId, date, invoiceMonth: target.month })
      toast.success('Estorno lançado na fatura.')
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
      <p className="text-sm text-slate-500 dark:text-slate-400">
        {target.card.name} · fatura de {formatMonthLabel(target.month).toLowerCase()}. O valor sai do total da fatura e da despesa da categoria.
      </p>
      <Field label="Descrição">
        {(id) => (
          <TextInput id={id} value={description} maxLength={120} placeholder="Ex.: Devolução da camiseta" onChange={(e) => setDescription(e.target.value)} />
        )}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Valor devolvido">{(id) => <MoneyInput id={id} value={amount} onChange={setAmount} />}</Field>
        <Field label="Data do estorno">{(id) => <DateInput id={id} value={date} onChange={setDate} />}</Field>
      </div>
      <Field label="Categoria" hint="A mesma da compra estornada.">
        {(id) => (
          <Select id={id} value={categoryId} onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : '')}>
            <option value="">Selecione…</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={saving || amount <= 0}>
          {saving ? 'Salvando…' : 'Lançar estorno'}
        </Button>
      </div>
    </form>
  )
}
