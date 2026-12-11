import { useState, type FormEvent, type ReactNode } from 'react'
import { todayIso } from '@shared/date'
import type { DebtView } from '@shared/schemas/debts'
import { call } from '@renderer/lib/api'
import { notifyDataChanged } from '@renderer/lib/data'
import { Modal } from '@renderer/components/ui/Modal'
import { Button } from '@renderer/components/ui/Button'
import { DateInput, Field, MoneyInput, Select, TextArea, TextInput } from '@renderer/components/ui/Form'
import { ErrorBox } from '@renderer/components/ui/Misc'
import { useToast } from '@renderer/components/ui/Toast'

export function DebtFormModal({ open, debt, onClose }: { open: boolean; debt?: DebtView; onClose: () => void }): ReactNode {
  return (
    <Modal open={open} onClose={onClose} title={debt ? 'Editar dívida' : 'Nova dívida'} width="max-w-xl">
      {open && <DebtForm debt={debt} onDone={onClose} />}
    </Modal>
  )
}

/** Converte "1,99" em 199 (centésimos de ponto percentual). */
const parseRate = (s: string): number | null => {
  const t = s.trim().replace('%', '').replace(',', '.')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN
}
const formatRate = (bp: number | null): string => (bp == null ? '' : (bp / 100).toFixed(2).replace('.', ','))

function DebtForm({ debt, onDone }: { debt?: DebtView; onDone: () => void }): ReactNode {
  const toast = useToast()
  const [name, setName] = useState(debt?.name ?? '')
  const [creditor, setCreditor] = useState(debt?.creditor ?? '')
  const [original, setOriginal] = useState(debt?.originalAmountCents ?? 0)
  const [balance, setBalance] = useState(debt?.balanceCents ?? 0)
  const [balanceTouched, setBalanceTouched] = useState(!!debt)
  const [balanceDate, setBalanceDate] = useState(debt?.balanceDate ?? todayIso())
  const [rate, setRate] = useState(formatRate(debt?.monthlyInterestBp ?? null))
  const [contractDate, setContractDate] = useState(debt?.contractDate ?? todayIso())
  const [dueDate, setDueDate] = useState(debt?.dueDate ?? '')
  const [installmentCount, setInstallmentCount] = useState<number | ''>(debt?.installmentCount ?? '')
  const [installmentCents, setInstallmentCents] = useState(debt?.installmentCents ?? 0)
  const [paidBefore, setPaidBefore] = useState<number | ''>(debt?.paidInstallmentsBefore ?? 0)
  const [status, setStatus] = useState<'ativa' | 'renegociada'>(debt?.storedStatus ?? 'ativa')
  const [notes, setNotes] = useState(debt?.notes ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const hasInstallments = installmentCount !== ''

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setError(null)
    const bp = parseRate(rate)
    if (Number.isNaN(bp)) return setError('Juros mensais inválidos. Use, por exemplo, 1,99.')
    setSaving(true)
    try {
      const data = {
        name,
        creditor: creditor || null,
        originalAmountCents: original,
        balanceCents: balance,
        balanceDate,
        monthlyInterestBp: bp,
        contractDate,
        dueDate: dueDate || null,
        installmentCount: hasInstallments ? installmentCount : null,
        installmentCents: hasInstallments ? installmentCents || null : null,
        paidInstallmentsBefore: hasInstallments ? paidBefore || 0 : 0,
        status,
        notes: notes || null
      }
      if (debt) await call('debts:update', { id: debt.id, data })
      else await call('debts:create', data)
      toast.success(debt ? 'Dívida atualizada.' : 'Dívida cadastrada.')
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
        <Field label="Nome">
          {(id) => <TextInput id={id} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Financiamento do carro" required />}
        </Field>
        <Field label="Credor (opcional)">
          {(id) => <TextInput id={id} value={creditor} maxLength={80} onChange={(e) => setCreditor(e.target.value)} placeholder="Banco, pessoa, loja" />}
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Valor original">
          {(id) => (
            <MoneyInput
              id={id}
              value={original}
              onChange={(v) => {
                setOriginal(v)
                if (!balanceTouched) setBalance(v)
              }}
            />
          )}
        </Field>
        <Field label="Data da contratação">{(id) => <DateInput id={id} value={contractDate} onChange={setContractDate} />}</Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field
          label={debt ? 'Saldo devedor de partida' : 'Quanto você ainda deve'}
          hint={debt ? 'Pagamentos registrados no app abatem deste valor.' : 'Saldo atual, com juros, se houver.'}
        >
          {(id) => (
            <MoneyInput
              id={id}
              value={balance}
              onChange={(v) => {
                setBalance(v)
                setBalanceTouched(true)
              }}
            />
          )}
        </Field>
        <Field label="Saldo informado em">{(id) => <DateInput id={id} value={balanceDate} onChange={setBalanceDate} />}</Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Nº de parcelas (opcional)">
          {(id) => (
            <TextInput
              id={id}
              inputMode="numeric"
              value={installmentCount}
              onChange={(e) => {
                const v = e.target.value.replace(/\D/g, '').slice(0, 3)
                setInstallmentCount(v ? Number(v) : '')
              }}
            />
          )}
        </Field>
        <Field label="Valor da parcela">
          {(id) => <MoneyInput id={id} value={installmentCents} onChange={setInstallmentCents} disabled={!hasInstallments} />}
        </Field>
        <Field label="Já pagas antes do app">
          {(id) => (
            <TextInput
              id={id}
              inputMode="numeric"
              disabled={!hasInstallments}
              value={hasInstallments ? paidBefore : ''}
              onChange={(e) => {
                const v = e.target.value.replace(/\D/g, '').slice(0, 3)
                setPaidBefore(v ? Number(v) : '')
              }}
            />
          )}
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Juros ao mês % (opcional)">
          {(id) => <TextInput id={id} inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="Ex.: 1,99" />}
        </Field>
        <Field label="Vencimento final (opcional)">{(id) => <DateInput id={id} value={dueDate} onChange={setDueDate} />}</Field>
        <Field label="Situação">
          {(id) => (
            <Select id={id} value={status} onChange={(e) => setStatus(e.target.value as 'ativa' | 'renegociada')}>
              <option value="ativa">Ativa</option>
              <option value="renegociada">Renegociada</option>
            </Select>
          )}
        </Field>
      </div>
      <Field label="Observações (opcional)">
        {(id) => <TextArea id={id} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />}
      </Field>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        A dívida fica quitada automaticamente quando o saldo devedor chega a zero.
      </p>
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
