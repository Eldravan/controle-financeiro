import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { todayIso } from '@shared/date'
import {
  INVESTMENT_TYPES,
  INVESTMENT_TYPE_LABELS,
  type InvestmentType,
  type InvestmentView
} from '@shared/schemas/investments'
import type { AccountView } from '@shared/schemas/finance'
import { call } from '@renderer/lib/api'
import { notifyDataChanged } from '@renderer/lib/data'
import { useMoney } from '@renderer/hooks/useMoney'
import { Modal } from '@renderer/components/ui/Modal'
import { Button } from '@renderer/components/ui/Button'
import { DateInput, Field, MoneyInput, Select, TextArea, TextInput } from '@renderer/components/ui/Form'
import { ErrorBox } from '@renderer/components/ui/Misc'
import { useToast } from '@renderer/components/ui/Toast'

/** Contas que podem aplicar/receber resgates: dinheiro convencional ativo. */
function useConventionalAccounts(onError: (m: string) => void): AccountView[] {
  const [accounts, setAccounts] = useState<AccountView[]>([])
  useEffect(() => {
    call('accounts:list').then(
      (list) => setAccounts(list.filter((a) => a.nature === 'convencional' && !a.archived)),
      (e: Error) => onError(e.message)
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return accounts
}

const OUTSIDE = 'fora'

function Footer({ onCancel, saving, label = 'Salvar', disabled }: { onCancel: () => void; saving: boolean; label?: string; disabled?: boolean }): ReactNode {
  return (
    <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
      <Button variant="secondary" onClick={onCancel}>
        Cancelar
      </Button>
      <Button type="submit" disabled={saving || disabled}>
        {saving ? 'Salvando…' : label}
      </Button>
    </div>
  )
}

/* ------------------------------------------------------------ Cadastro */

export function InvestmentFormModal({ open, investment, onClose }: { open: boolean; investment?: InvestmentView; onClose: () => void }): ReactNode {
  return (
    <Modal open={open} onClose={onClose} title={investment ? 'Editar investimento' : 'Novo investimento'} width="max-w-xl">
      {open && <InvestmentForm investment={investment} onDone={onClose} />}
    </Modal>
  )
}

function InvestmentForm({ investment, onDone }: { investment?: InvestmentView; onDone: () => void }): ReactNode {
  const toast = useToast()
  const money = useMoney()
  const [error, setError] = useState<string | null>(null)
  const accounts = useConventionalAccounts(setError)
  const [name, setName] = useState(investment?.name ?? '')
  const [institution, setInstitution] = useState(investment?.institution ?? '')
  const [type, setType] = useState<InvestmentType>(investment?.type ?? 'cdb')
  const [date, setDate] = useState(investment?.applicationDate ?? todayIso())
  const [notes, setNotes] = useState(investment?.notes ?? '')
  const [initial, setInitial] = useState(0)
  const [source, setSource] = useState<string>(OUTSIDE)
  const [saving, setSaving] = useState(false)

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      const base = { name, institution: institution || null, type, applicationDate: date, notes: notes || null }
      if (investment) await call('investments:update', { id: investment.id, data: base })
      else
        await call('investments:create', {
          ...base,
          initialAmountCents: initial,
          initialAccountId: initial > 0 && source !== OUTSIDE ? Number(source) : null
        })
      toast.success(investment ? 'Investimento atualizado.' : 'Investimento cadastrado.')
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
          {(id) => <TextInput id={id} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Ex.: CDB 110% CDI" required />}
        </Field>
        <Field label="Instituição (opcional)">
          {(id) => <TextInput id={id} value={institution} maxLength={80} onChange={(e) => setInstitution(e.target.value)} placeholder="Banco, corretora" />}
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Tipo">
          {(id) => (
            <Select id={id} value={type} onChange={(e) => setType(e.target.value as InvestmentType)}>
              {INVESTMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {INVESTMENT_TYPE_LABELS[t]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Data da aplicação">{(id) => <DateInput id={id} value={date} onChange={setDate} />}</Field>
      </div>
      {!investment && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Valor aplicado (opcional)">{(id) => <MoneyInput id={id} value={initial} onChange={setInitial} />}</Field>
          <Field label="Origem do dinheiro">
            {(id) => (
              <Select id={id} value={source} disabled={initial === 0} onChange={(e) => setSource(e.target.value)}>
                <option value={OUTSIDE}>Já estava investido (não mexe nas contas)</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    Sai de {a.name} · {money(a.balanceCents)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
      )}
      <Field label="Observações (opcional)">
        {(id) => <TextArea id={id} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />}
      </Field>
      {!investment && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Aplicar não é despesa: o dinheiro só muda de lugar. O rendimento aparece quando você atualizar o valor atual.
        </p>
      )}
      <Footer onCancel={onDone} saving={saving} />
    </form>
  )
}

/* ------------------------------------------------------------ Aplicar / resgatar */

export interface TxTarget {
  investment: InvestmentView
  kind: 'aplicacao' | 'resgate'
}

export function InvestmentTxModal({ target, onClose }: { target: TxTarget | null; onClose: () => void }): ReactNode {
  return (
    <Modal open={target !== null} onClose={onClose} title={target?.kind === 'resgate' ? 'Resgatar' : 'Aplicar'} width="max-w-md">
      {target && <TxForm target={target} onDone={onClose} />}
    </Modal>
  )
}

const LAST_TX = 'cf:ultimo:investimento'

function TxForm({ target, onDone }: { target: TxTarget; onDone: () => void }): ReactNode {
  const toast = useToast()
  const money = useMoney()
  const { investment, kind } = target
  const [error, setError] = useState<string | null>(null)
  const accounts = useConventionalAccounts(setError)
  const [source, setSource] = useState<string>(localStorage.getItem(LAST_TX) ?? '')
  const [amount, setAmount] = useState(kind === 'resgate' ? investment.currentValueCents : 0)
  const [date, setDate] = useState(todayIso())
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (accounts.length > 0 && source !== OUTSIDE && !accounts.some((a) => String(a.id) === source)) setSource('')
  }, [accounts, source])

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (source === '') return setError(kind === 'resgate' ? 'Escolha para onde vai o dinheiro.' : 'Escolha de onde sai o dinheiro.')
    setSaving(true)
    setError(null)
    try {
      await call('investments:addTransaction', {
        investmentId: investment.id,
        kind,
        accountId: source === OUTSIDE ? null : Number(source),
        amountCents: amount,
        date,
        notes: notes || null
      })
      localStorage.setItem(LAST_TX, source)
      toast.success(kind === 'resgate' ? 'Resgate registrado.' : 'Aplicação registrada.')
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
        <strong>{investment.name}</strong>
        <div className="mt-1 flex justify-between tabular-nums">
          <span>Valor atual</span>
          <span className="font-semibold">{money(investment.currentValueCents)}</span>
        </div>
      </div>
      <Field label={kind === 'resgate' ? 'Dinheiro vai para' : 'Dinheiro sai de'}>
        {(id) => (
          <Select id={id} value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="">Selecione…</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} · {money(a.balanceCents)}
              </option>
            ))}
            <option value={OUTSIDE}>{kind === 'resgate' ? 'Fora das contas do app' : 'Fora das contas do app (já tinha o dinheiro investido)'}</option>
          </Select>
        )}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Valor">{(id) => <MoneyInput id={id} autoFocus value={amount} onChange={setAmount} />}</Field>
        <Field label="Data">{(id) => <DateInput id={id} value={date} onChange={setDate} />}</Field>
      </div>
      <Field label="Observação (opcional)">
        {(id) => <TextInput id={id} value={notes} maxLength={300} onChange={(e) => setNotes(e.target.value)} />}
      </Field>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        {kind === 'resgate'
          ? 'O resgate devolve dinheiro à conta e não conta como receita.'
          : 'A aplicação tira dinheiro da conta e não conta como despesa.'}
      </p>
      <Footer onCancel={onDone} saving={saving} label={kind === 'resgate' ? 'Resgatar' : 'Aplicar'} disabled={amount <= 0} />
    </form>
  )
}

/* ------------------------------------------------------------ Valor atual */

export function ValuationModal({ investment, onClose }: { investment: InvestmentView | null; onClose: () => void }): ReactNode {
  return (
    <Modal open={investment !== null} onClose={onClose} title="Atualizar valor atual" width="max-w-md">
      {investment && <ValuationForm investment={investment} onDone={onClose} />}
    </Modal>
  )
}

function ValuationForm({ investment, onDone }: { investment: InvestmentView; onDone: () => void }): ReactNode {
  const toast = useToast()
  const money = useMoney()
  const [value, setValue] = useState(investment.currentValueCents)
  const [date, setDate] = useState(todayIso())
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const profit = value + investment.redeemedCents - investment.appliedCents

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await call('investments:setValuation', { investmentId: investment.id, date, valueCents: value })
      toast.success('Valor atualizado.')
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
        Informe quanto <strong>{investment.name}</strong> vale hoje, conforme o extrato do banco ou da corretora.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Valor atual">{(id) => <MoneyInput id={id} autoFocus value={value} onChange={setValue} />}</Field>
        <Field label="Data">{(id) => <DateInput id={id} value={date} onChange={setDate} max={todayIso()} />}</Field>
      </div>
      <p className="text-sm">
        Rendimento total:{' '}
        <span className={profit >= 0 ? 'font-semibold text-receita tabular-nums' : 'font-semibold text-despesa tabular-nums'}>
          {profit >= 0 ? '+' : '−'} {money(Math.abs(profit))}
        </span>
        <span className="block text-xs text-slate-500 dark:text-slate-400">Atualizar o valor não mexe em nenhuma conta.</span>
      </p>
      <Footer onCancel={onDone} saving={saving} />
    </form>
  )
}
