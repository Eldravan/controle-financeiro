import { useState, type FormEvent, type ReactNode } from 'react'
import { formatMonthLabel, todayIso } from '@shared/date'
import { invoiceDates, invoiceMonthForPurchase } from '@shared/cards'
import { formatDateBR } from '@shared/date'
import type { CardView } from '@shared/schemas/cards'
import { call } from '@renderer/lib/api'
import { notifyDataChanged } from '@renderer/lib/data'
import { Modal } from '@renderer/components/ui/Modal'
import { Button } from '@renderer/components/ui/Button'
import { Field, MoneyInput, Select, TextArea, TextInput } from '@renderer/components/ui/Form'
import { ColorPicker, ErrorBox } from '@renderer/components/ui/Misc'
import { useToast } from '@renderer/components/ui/Toast'

const DAYS = Array.from({ length: 31 }, (_, i) => i + 1)

export function CardFormModal({ open, card, onClose }: { open: boolean; card?: CardView; onClose: () => void }): ReactNode {
  return (
    <Modal open={open} onClose={onClose} title={card ? 'Editar cartão' : 'Novo cartão de crédito'} width="max-w-xl">
      {open && <CardForm card={card} onDone={onClose} />}
    </Modal>
  )
}

function CardForm({ card, onDone }: { card?: CardView; onDone: () => void }): ReactNode {
  const toast = useToast()
  const [name, setName] = useState(card?.name ?? '')
  const [institution, setInstitution] = useState(card?.institution ?? '')
  const [limit, setLimit] = useState(card?.limitCents ?? 0)
  const [closingDay, setClosingDay] = useState(card?.closingDay ?? 1)
  const [dueDay, setDueDay] = useState(card?.dueDay ?? 10)
  const [color, setColor] = useState(card?.color ?? '#8b5cf6')
  const [notes, setNotes] = useState(card?.notes ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Prévia do calendário para o usuário conferir fechamento e vencimento.
  const next = invoiceMonthForPurchase(todayIso(), closingDay, dueDay)
  const preview = invoiceDates(next, closingDay, dueDay)

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const data = { name, institution: institution || null, limitCents: limit, closingDay, dueDay, color, notes: notes || null }
      if (card) await call('cards:update', { id: card.id, data })
      else await call('cards:create', data)
      toast.success(card ? 'Cartão atualizado.' : 'Cartão cadastrado.')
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
      <div className="grid grid-cols-2 gap-3">
        <Field label="Nome do cartão">
          {(id) => <TextInput id={id} value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Nubank, Inter Gold" required />}
        </Field>
        <Field label="Banco ou emissor (opcional)">
          {(id) => <TextInput id={id} value={institution} maxLength={80} onChange={(e) => setInstitution(e.target.value)} />}
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Limite total">{(id) => <MoneyInput id={id} value={limit} onChange={setLimit} />}</Field>
        <Field label="Dia do fechamento">
          {(id) => (
            <Select id={id} value={closingDay} onChange={(e) => setClosingDay(Number(e.target.value))}>
              {DAYS.map((d) => (
                <option key={d} value={d}>
                  Dia {d}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Dia do vencimento">
          {(id) => (
            <Select id={id} value={dueDay} onChange={(e) => setDueDay(Number(e.target.value))}>
              {DAYS.map((d) => (
                <option key={d} value={d}>
                  Dia {d}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/50 dark:text-slate-300">
        Compras feitas hoje entram na fatura de <strong>{formatMonthLabel(next).toLowerCase()}</strong>, que fecha em{' '}
        {formatDateBR(preview.closingDate)} e vence em {formatDateBR(preview.dueDate)}. Compras no dia do fechamento já vão para a fatura
        seguinte.
        {card && (card.closingDay !== closingDay || card.dueDay !== dueDay) && (
          <span className="mt-1 block">As faturas ainda sem pagamento passam a usar as novas datas.</span>
        )}
      </p>
      <Field label="Cor de identificação">{() => <ColorPicker value={color} onChange={setColor} />}</Field>
      <Field label="Observações (opcional)">
        {(id) => <TextArea id={id} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />}
      </Field>
      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? 'Salvando…' : 'Salvar'}
        </Button>
      </div>
    </form>
  )
}
