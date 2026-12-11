import { useState, type FormEvent, type ReactNode } from 'react'
import { ACCOUNT_TYPE_LABELS, natureOfType, type AccountNature, type AccountType } from '@shared/domain'
import { todayIso } from '@shared/date'
import type { AccountView } from '@shared/schemas/finance'
import { call } from '@renderer/lib/api'
import { notifyDataChanged } from '@renderer/lib/data'
import { Modal } from '@renderer/components/ui/Modal'
import { Button } from '@renderer/components/ui/Button'
import { DateInput, Field, MoneyInput, Select, TextArea, TextInput } from '@renderer/components/ui/Form'
import { ColorPicker, ErrorBox } from '@renderer/components/ui/Misc'
import { SegmentedControl } from '@renderer/components/ui/Controls'
import { useToast } from '@renderer/components/ui/Toast'

const CONVENTIONAL_TYPES: AccountType[] = ['corrente', 'poupanca', 'digital', 'dinheiro', 'carteira']
const BENEFIT_TYPES: AccountType[] = ['vale_alimentacao', 'vale_refeicao', 'beneficio']

const DEFAULT_COLORS: Partial<Record<AccountType, string>> = {
  dinheiro: '#16a34a',
  carteira: '#16a34a',
  vale_alimentacao: '#f97316',
  vale_refeicao: '#ef4444',
  beneficio: '#f59e0b',
  poupanca: '#14b8a6'
}

export function AccountFormModal({
  open,
  account,
  initialType,
  onClose
}: {
  open: boolean
  account?: AccountView
  initialType?: AccountType
  onClose: () => void
}): ReactNode {
  return (
    <Modal open={open} onClose={onClose} title={account ? 'Editar conta' : 'Nova conta'} width="max-w-xl">
      {open && <AccountForm account={account} initialType={initialType} onDone={onClose} />}
    </Modal>
  )
}

function AccountForm({ account, initialType, onDone }: { account?: AccountView; initialType?: AccountType; onDone: () => void }): ReactNode {
  const toast = useToast()
  const [name, setName] = useState(account?.name ?? '')
  const [institution, setInstitution] = useState(account?.institution ?? '')
  const [type, setType] = useState<AccountType>(account?.type ?? initialType ?? 'corrente')
  const [otherNature, setOtherNature] = useState<AccountNature>(account?.nature ?? 'convencional')
  const [initialBalance, setInitialBalance] = useState(account?.initialBalanceCents ?? 0)
  const [initialDate, setInitialDate] = useState(account?.initialBalanceDate ?? todayIso())
  const [color, setColor] = useState(account?.color ?? DEFAULT_COLORS[initialType ?? 'corrente'] ?? '#3b82f6')
  const [notes, setNotes] = useState(account?.notes ?? '')
  const [monthlyCredit, setMonthlyCredit] = useState(account?.monthlyCreditCents ?? 0)
  const [creditDay, setCreditDay] = useState<number | ''>(account?.creditDay ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const nature = natureOfType(type) ?? otherNature
  const isBenefit = nature === 'beneficio'
  const hasMovements = (account?.movementCount ?? 0) > 0

  const changeType = (t: AccountType): void => {
    setType(t)
    if (!account && DEFAULT_COLORS[t]) setColor(DEFAULT_COLORS[t]!)
  }

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setError(null)
    if (!name.trim()) return setError('Informe o nome da conta.')
    if (isBenefit && initialBalance < 0) return setError('O saldo de um benefício não pode ser negativo.')
    setSaving(true)
    const data = {
      name,
      institution: institution || null,
      type,
      nature: type === 'outra' ? otherNature : undefined,
      initialBalanceCents: initialBalance,
      initialBalanceDate: initialDate,
      color,
      notes: notes || null,
      monthlyCreditCents: isBenefit && monthlyCredit > 0 ? monthlyCredit : null,
      creditDay: isBenefit && creditDay !== '' ? creditDay : null
    }
    try {
      if (account) await call('accounts:update', { id: account.id, data })
      else await call('accounts:create', data)
      toast.success(account ? 'Conta atualizada.' : 'Conta cadastrada.')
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
        <Field label="Nome da conta">
          {(id) => (
            <TextInput id={id} autoFocus value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Ex.: Nubank, Carteira, VA" />
          )}
        </Field>
        <Field label="Instituição ou estabelecimento (opcional)">
          {(id) => (
            <TextInput id={id} value={institution} maxLength={80} onChange={(e) => setInstitution(e.target.value)} placeholder="Ex.: Banco Inter, Alelo" />
          )}
        </Field>
      </div>

      <Field label="Tipo de conta" hint={hasMovements ? 'Com movimentações, só é possível trocar para um tipo da mesma natureza.' : undefined}>
        {(id) => (
          <Select id={id} value={type} onChange={(e) => changeType(e.target.value as AccountType)}>
            <optgroup label="Dinheiro convencional">
              {CONVENTIONAL_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ACCOUNT_TYPE_LABELS[t]}
                </option>
              ))}
            </optgroup>
            <optgroup label="Benefícios">
              {BENEFIT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ACCOUNT_TYPE_LABELS[t]}
                </option>
              ))}
            </optgroup>
            <optgroup label="Personalizada">
              <option value="outra">{ACCOUNT_TYPE_LABELS.outra}</option>
            </optgroup>
          </Select>
        )}
      </Field>

      {type === 'outra' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-3 dark:bg-slate-800/50">
          <span className="text-sm">Esta conta guarda:</span>
          <SegmentedControl
            label="Natureza da conta"
            value={otherNature}
            onChange={setOtherNature}
            options={[
              { value: 'convencional', label: 'Dinheiro convencional' },
              { value: 'beneficio', label: 'Saldo de benefício' }
            ]}
          />
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Field label="Saldo inicial" hint={isBenefit ? undefined : 'Digite "-" para saldo negativo.'}>
          {(id) => <MoneyInput id={id} value={initialBalance} onChange={setInitialBalance} allowNegative={!isBenefit} />}
        </Field>
        <Field label="Data do saldo inicial" hint="Movimentações a partir desta data alteram o saldo.">
          {(id) => <DateInput id={id} value={initialDate} onChange={setInitialDate} required />}
        </Field>
      </div>

      {isBenefit && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Valor mensal recebido (opcional)">
            {(id) => <MoneyInput id={id} value={monthlyCredit} onChange={setMonthlyCredit} />}
          </Field>
          <Field label="Dia do crédito (opcional)">
            {(id) => (
              <Select id={id} value={creditDay} onChange={(e) => setCreditDay(e.target.value ? Number(e.target.value) : '')}>
                <option value="">Não informado</option>
                {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>
                    Dia {d}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
      )}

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
