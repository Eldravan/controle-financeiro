import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowDownCircle, ArrowLeftRight, ArrowUpCircle, Lock } from 'lucide-react'
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, type PaymentMethod, type TransactionStatus } from '@shared/domain'
import { formatMonthLabel, isValidIsoDate, todayIso } from '@shared/date'
import { invoiceMonthForPurchase } from '@shared/cards'
import type { CardView, PurchaseView } from '@shared/schemas/cards'
import type { AccountView, CategoryView, MovementRow } from '@shared/schemas/finance'
import { call } from '@renderer/lib/api'
import { cn } from '@renderer/lib/cn'
import { notifyDataChanged } from '@renderer/lib/data'
import { Modal } from '@renderer/components/ui/Modal'
import { Button } from '@renderer/components/ui/Button'
import { DateInput, Field, MoneyInput, Select, TextArea, TextInput } from '@renderer/components/ui/Form'
import { ErrorBox } from '@renderer/components/ui/Misc'
import { useToast } from '@renderer/components/ui/Toast'
import { useMoney } from '@renderer/hooks/useMoney'

export type MovementMode = 'despesa' | 'receita' | 'transferencia'

export interface MovementModalOptions {
  mode?: MovementMode
  /** Registro existente a editar (receita, despesa ou transferência). */
  edit?: Extract<MovementRow, { source: 'transacao' | 'transferencia' }>
  /** Compra no cartão a editar. */
  editPurchase?: PurchaseView
  /** Conta pré-selecionada (ex.: "Registrar compra" no VA). */
  accountId?: number
  /** Cartão pré-selecionado (ex.: "Nova compra" na tela de cartões). */
  cardId?: number
  /** Conta de origem pré-selecionada em transferências. */
  fromAccountId?: number
}

type OpenFn = (options?: MovementModalOptions) => void
const MovementModalContext = createContext<OpenFn | null>(null)

export function useMovementModal(): OpenFn {
  const ctx = useContext(MovementModalContext)
  if (!ctx) throw new Error('useMovementModal deve ser usado dentro de MovementModalProvider')
  return ctx
}

export function MovementModalProvider({ children }: { children: ReactNode }): ReactNode {
  const [options, setOptions] = useState<MovementModalOptions | null>(null)
  const [key, setKey] = useState(0)
  const open = useCallback<OpenFn>((opts = {}) => {
    setKey((k) => k + 1)
    setOptions(opts)
  }, [])

  return (
    <MovementModalContext.Provider value={open}>
      {children}
      <Modal
        open={options !== null}
        onClose={() => setOptions(null)}
        title={options?.editPurchase ? 'Editar compra no cartão' : options?.edit ? 'Editar movimentação' : 'Nova movimentação'}
        width="max-w-xl"
      >
        {options && <MovementForm key={key} options={options} onDone={() => setOptions(null)} />}
      </Modal>
    </MovementModalContext.Provider>
  )
}

/* ------------------------------------------------------------------------ */

interface LastUsed {
  accountId?: number
  cardId?: number
  categoryId?: number
}
const lastKey = (mode: MovementMode): string => `cf:ultimo:${mode}`
const readLast = (mode: MovementMode): LastUsed => {
  try {
    return JSON.parse(localStorage.getItem(lastKey(mode)) ?? '{}') as LastUsed
  } catch {
    return {}
  }
}
const writeLast = (mode: MovementMode, v: LastUsed): void => localStorage.setItem(lastKey(mode), JSON.stringify(v))

function defaultPaymentMethod(account: AccountView | undefined): PaymentMethod | null {
  if (!account) return null
  if (account.nature === 'beneficio') return 'beneficio'
  if (account.type === 'dinheiro' || account.type === 'carteira') return 'dinheiro'
  return 'pix'
}

const MODES: Array<{ value: MovementMode; label: string; icon: typeof ArrowDownCircle; active: string }> = [
  { value: 'despesa', label: 'Despesa', icon: ArrowDownCircle, active: 'border-red-500 bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300' },
  { value: 'receita', label: 'Receita', icon: ArrowUpCircle, active: 'border-green-500 bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-300' },
  {
    value: 'transferencia',
    label: 'Transferência',
    icon: ArrowLeftRight,
    active: 'border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300'
  }
]

function MovementForm({ options, onDone }: { options: MovementModalOptions; onDone: () => void }): ReactNode {
  const toast = useToast()
  const money = useMoney()
  const editP = options.editPurchase
  const edit = options.edit ?? editP
  const editTx = options.edit?.source === 'transacao' ? options.edit : undefined
  const editTr = options.edit?.source === 'transferencia' ? options.edit : undefined

  const initialMode: MovementMode = editTr
    ? 'transferencia'
    : editTx
      ? (editTx.kind as 'receita' | 'despesa')
      : (options.mode ?? 'despesa')

  const [mode, setMode] = useState<MovementMode>(initialMode)
  const [accounts, setAccounts] = useState<AccountView[]>([])
  const [categories, setCategories] = useState<CategoryView[]>([])
  const [cards, setCards] = useState<CardView[]>([])
  const [loaded, setLoaded] = useState(false)

  const last = useMemo(() => readLast(initialMode), [initialMode])
  const preset = options.accountId !== undefined || options.cardId !== undefined
  const [amount, setAmount] = useState(editP?.totalCents ?? options.edit?.amountCents ?? 0)
  const [description, setDescription] = useState(editP?.description ?? options.edit?.description ?? '')
  const [categoryId, setCategoryId] = useState<number | ''>(
    editP?.categoryId ?? editTx?.category?.id ?? (options.accountId ? '' : (last.categoryId ?? ''))
  )
  const [accountId, setAccountId] = useState<number | ''>(
    editP ? '' : editTx ? (editTx.account?.id ?? '') : preset ? (options.accountId ?? '') : (last.cardId ? '' : (last.accountId ?? ''))
  )
  const [cardId, setCardId] = useState<number | ''>(editP?.cardId ?? (preset ? (options.cardId ?? '') : (last.cardId ?? '')))
  const [installments, setInstallments] = useState(editP?.installmentCount ?? 1)
  const [paidBefore, setPaidBefore] = useState(editP?.paidInstallmentsBefore ?? 0)
  const [date, setDate] = useState(editP?.purchaseDate ?? options.edit?.date ?? todayIso())
  const [status, setStatus] = useState<TransactionStatus>(editTx?.status ?? 'efetivada')
  const [dueDate, setDueDate] = useState(editTx?.dueDate ?? '')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | null>(editTx?.paymentMethod ?? null)
  const [merchant, setMerchant] = useState(editTx?.merchant ?? '')
  const [notes, setNotes] = useState(editP?.notes ?? editTx?.notes ?? '')
  const [fromId, setFromId] = useState<number | ''>(editTr?.fromAccount.id ?? options.fromAccountId ?? '')
  const [toId, setToId] = useState<number | ''>(editTr?.toAccount.id ?? '')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const amountRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    Promise.all([call('accounts:list'), call('categories:list'), call('cards:list')]).then(
      ([a, c, k]) => {
        setAccounts(a)
        setCategories(c)
        setCards(k)
        setLoaded(true)
      },
      (e: Error) => setError(e.message)
    )
  }, [])

  // Contas disponíveis: ativas (ou a conta do registro em edição).
  const keepIds = new Set([editTx?.account?.id, editTr?.fromAccount.id, editTr?.toAccount.id])
  const usable = accounts.filter((a) => !a.archived || keepIds.has(a.id))
  const conventional = usable.filter((a) => a.nature === 'convencional')
  const benefits = usable.filter((a) => a.nature === 'beneficio')
  const selectedAccount = accounts.find((a) => a.id === accountId)
  const isBenefit = selectedAccount?.nature === 'beneficio'
  const usableCards = cards.filter((c) => !c.archived || c.id === editP?.cardId)
  const selectedCard = mode === 'despesa' ? cards.find((c) => c.id === cardId) : undefined
  const isCard = selectedCard !== undefined
  const locked = editP?.locked ?? false
  const effectivePaidBefore = installments > 1 ? Math.min(paidBefore, installments - 1) : 0
  // Sem parcelas pagas antes: fatura pela data da compra. Com elas: a próxima fatura em aberto a partir de hoje.
  const firstInvoice = (() => {
    // Enquanto a data está sendo digitada (incompleta), não há fatura para mostrar.
    if (!selectedCard || !isValidIsoDate(date)) return null
    const byPurchase = invoiceMonthForPurchase(date, selectedCard.closingDay, selectedCard.dueDay)
    if (effectivePaidBefore === 0) return byPurchase
    const byToday = invoiceMonthForPurchase(todayIso(), selectedCard.closingDay, selectedCard.dueDay)
    return byToday > byPurchase ? byToday : byPurchase
  })()
  const sameSchedule =
    !!editP && editP.purchaseDate === date && editP.cardId === selectedCard?.id && editP.paidInstallmentsBefore === effectivePaidBefore
  const firstLabel = effectivePaidBefore > 0 ? `Parcela ${effectivePaidBefore + 1}/${installments}` : '1ª parcela'
  /** Só as parcelas lançadas ocupam limite. */
  const committedByThis = installments > 0 ? Math.round((amount * (installments - effectivePaidBefore)) / installments) : amount

  // Se a conta lembrada/pré-selecionada não serve para o modo atual, limpa.
  useEffect(() => {
    if (loaded && cardId !== '' && !cards.some((c) => c.id === cardId && (!c.archived || c.id === editP?.cardId))) setCardId('')
    if (!loaded || mode === 'transferencia' || accountId === '') return
    const acc = accounts.find((a) => a.id === accountId)
    if (!acc || (acc.archived && !keepIds.has(acc.id)) || (mode === 'receita' && acc.nature === 'beneficio')) {
      setAccountId('')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, mode, accountId, accounts])

  // Forma de pagamento padrão conforme a conta.
  useEffect(() => {
    if (isBenefit) setPaymentMethod('beneficio')
    else if (paymentMethod === 'beneficio' || paymentMethod === null) setPaymentMethod(defaultPaymentMethod(selectedAccount))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId, isBenefit])

  // Compras com benefício são sempre pagas no ato.
  useEffect(() => {
    if (isBenefit) setStatus('efetivada')
  }, [isBenefit])

  const kindCategories = categories.filter((c) => c.kind === mode)
  const foodCategories = kindCategories.filter((c) => c.food)
  const otherCategories = kindCategories.filter((c) => !c.food)

  const switchMode = (m: MovementMode): void => {
    if (edit) return
    setMode(m)
    setError(null)
    const l = readLast(m)
    setCategoryId(m === 'transferencia' ? '' : (l.categoryId ?? ''))
    if (!preset) {
      setAccountId(l.cardId ? '' : (l.accountId ?? ''))
      setCardId(m === 'despesa' ? (l.cardId ?? '') : '')
    }
    setStatus('efetivada')
  }

  const reset = (): void => {
    setAmount(0)
    setDescription('')
    setMerchant('')
    setNotes('')
    setInstallments(1)
    setError(null)
    amountRef.current?.focus()
  }

  const submit = async (e: FormEvent, again = false): Promise<void> => {
    e.preventDefault()
    if (saving) return
    setError(null)
    if (amount <= 0) return setError('Informe um valor maior que zero.')

    setSaving(true)
    try {
      if (mode === 'transferencia') {
        if (fromId === '' || toId === '') throw new Error('Selecione as contas de origem e destino.')
        const data = { fromAccountId: fromId, toAccountId: toId, amountCents: amount, date, description: description || null }
        if (editTr) await call('transfers:update', { id: editTr.id, data })
        else await call('transfers:create', data)
        toast.success(editTr ? 'Transferência atualizada.' : 'Transferência registrada.')
      } else if (isCard) {
        if (!description.trim()) throw new Error('Informe a descrição.')
        if (categoryId === '') throw new Error('Selecione a categoria.')
        const data = {
          cardId: selectedCard.id,
          description,
          totalCents: amount,
          categoryId,
          purchaseDate: date,
          installmentCount: installments,
          firstInvoiceMonth: editP && !locked && sameSchedule ? editP.firstInvoiceMonth : null,
          paidInstallmentsBefore: effectivePaidBefore,
          notes: notes || null
        }
        if (editP) await call('purchases:update', { id: editP.id, data })
        else await call('purchases:create', data)
        writeLast('despesa', { cardId: selectedCard.id, categoryId })
        toast.success(editP ? 'Compra atualizada.' : installments > 1 ? `Compra registrada em ${installments}x.` : 'Compra no cartão registrada.')
      } else {
        if (!description.trim()) throw new Error('Informe a descrição.')
        if (categoryId === '') throw new Error('Selecione a categoria.')
        const data = {
          kind: mode,
          description,
          amountCents: amount,
          categoryId,
          accountId: accountId === '' ? null : accountId,
          date,
          dueDate: status === 'pendente' && dueDate ? dueDate : null,
          paymentMethod: status === 'pendente' ? null : paymentMethod,
          status,
          merchant: merchant || null,
          notes: notes || null
        }
        if (editTx) await call('transactions:update', { id: editTx.id, data })
        else await call('transactions:create', data)
        writeLast(mode, { accountId: accountId === '' ? undefined : accountId, categoryId })
        toast.success(editTx ? 'Movimentação atualizada.' : mode === 'receita' ? 'Receita registrada.' : 'Despesa registrada.')
      }
      notifyDataChanged()
      if (again) reset()
      else onDone()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setSaving(false)
    }
  }

  const accountOption = (a: AccountView): ReactNode => (
    <option key={a.id} value={a.id}>
      {a.name} · {money(a.balanceCents)}
      {a.archived ? ' (arquivada)' : ''}
    </option>
  )

  if (!loaded && !error) return <div className="py-10 text-center text-sm text-slate-500">Carregando…</div>

  const noAccounts = usable.length === 0 && !(mode === 'despesa' && usableCards.length > 0)

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-4">
      <div className="grid grid-cols-3 gap-2">
        {MODES.map(({ value, label, icon: Icon, active }) => (
          <button
            key={value}
            type="button"
            disabled={!!edit && value !== mode}
            onClick={() => switchMode(value)}
            className={cn(
              'flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors disabled:opacity-40',
              mode === value ? active : 'border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
            )}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      {noAccounts && (
        <ErrorBox message="Cadastre uma conta em Contas e Carteiras antes de registrar movimentações efetivadas." />
      )}
      {error && <ErrorBox message={error} />}

      <div className="grid grid-cols-2 gap-3">
        <Field label="Valor">
          {(id) => <MoneyInput id={id} ref={amountRef} autoFocus value={amount} onChange={setAmount} disabled={locked} />}
        </Field>
        <Field label={isCard ? 'Data da compra' : status === 'pendente' ? 'Data prevista' : 'Data'}>
          {(id) => <DateInput id={id} value={date} onChange={setDate} required disabled={locked} />}
        </Field>
      </div>

      {mode === 'transferencia' ? (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label="De (origem)">
              {(id) => (
                <Select id={id} value={fromId} onChange={(e) => setFromId(e.target.value ? Number(e.target.value) : '')}>
                  <option value="">Selecione…</option>
                  {conventional.map(accountOption)}
                </Select>
              )}
            </Field>
            <Field label="Para (destino)">
              {(id) => (
                <Select id={id} value={toId} onChange={(e) => setToId(e.target.value ? Number(e.target.value) : '')}>
                  <option value="">Selecione…</option>
                  {conventional.filter((a) => a.id !== fromId).map(accountOption)}
                </Select>
              )}
            </Field>
          </div>
          <Field label="Descrição (opcional)">
            {(id) => (
              <TextInput id={id} value={description} maxLength={120} onChange={(e) => setDescription(e.target.value)} placeholder="Ex.: Saque, Pix entre contas" />
            )}
          </Field>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Transferências entre contas próprias não contam como receita nem despesa. Saldos de VA/VR não podem ser transferidos.
          </p>
        </>
      ) : (
        <>
          <Field label="Descrição">
            {(id) => (
              <TextInput
                id={id}
                value={description}
                maxLength={120}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={mode === 'receita' ? 'Ex.: Salário' : 'Ex.: Almoço, Conta de luz'}
              />
            )}
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label={status === 'pendente' ? 'Conta prevista (opcional)' : mode === 'receita' ? 'Recebido em' : 'Pago com'}>
              {(id) => (
                <Select
                  id={id}
                  value={isCard ? `c${cardId}` : accountId}
                  disabled={locked}
                  onChange={(e) => {
                    const v = e.target.value
                    if (v.startsWith('c')) {
                      setCardId(Number(v.slice(1)))
                      setAccountId('')
                    } else {
                      setCardId('')
                      setAccountId(v ? Number(v) : '')
                    }
                  }}
                >
                  <option value="">{status === 'pendente' ? 'Definir ao pagar' : 'Selecione…'}</option>
                  {!editP && <optgroup label="Contas">{conventional.map(accountOption)}</optgroup>}
                  {mode === 'despesa' && !editP && benefits.length > 0 && (
                    <optgroup label="Benefícios (VA/VR)">{benefits.map(accountOption)}</optgroup>
                  )}
                  {mode === 'despesa' && !editTx && usableCards.length > 0 && status !== 'pendente' && (
                    <optgroup label="Cartões de crédito">
                      {usableCards.map((c) => (
                        <option key={c.id} value={`c${c.id}`}>
                          {c.name} · disponível {money(c.availableCents)}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </Select>
              )}
            </Field>
            <Field label="Categoria">
              {(id) => (
                <Select id={id} value={categoryId} onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : '')}>
                  <option value="">Selecione…</option>
                  {mode === 'despesa' && isBenefit ? (
                    <>
                      <optgroup label="Alimentação">
                        {foodCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </optgroup>
                      <optgroup label="Outras">
                        {otherCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </optgroup>
                    </>
                  ) : (
                    kindCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))
                  )}
                </Select>
              )}
            </Field>
          </div>

          {isCard ? (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Parcelas">
                {(id) => (
                  <Select id={id} value={installments} disabled={locked} onChange={(e) => setInstallments(Number(e.target.value))}>
                    {Array.from({ length: Math.max(24, installments) }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {n === 1 ? 'À vista (1x)' : `${n}x de ${money(Math.ceil(amount / n))}`}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <div className="flex flex-col justify-end pb-2 text-xs text-slate-500 dark:text-slate-400">
                {editP && sameSchedule ? (
                  <span>
                    {firstLabel} na fatura de {formatMonthLabel(editP.firstInvoiceMonth).toLowerCase()}
                  </span>
                ) : (
                  firstInvoice && (
                    <span>
                      {firstLabel} na fatura de {formatMonthLabel(firstInvoice).toLowerCase()}
                    </span>
                  )
                )}
                {committedByThis > selectedCard.availableCents + (editP?.remainingCents ?? 0) && (
                  <span className="font-medium text-amber-600 dark:text-amber-400">Acima do limite disponível</span>
                )}
              </div>
              {installments > 1 && (
                <Field
                  label="Parcelas já pagas antes de usar o app"
                  className="col-span-2"
                  hint="Ex.: compra em 10x com 4 parcelas já pagas → o app lança da 5/10 à 10/10. As já pagas não contam como despesa nem ocupam limite."
                >
                  {(id) => (
                    <Select
                      id={id}
                      value={effectivePaidBefore}
                      disabled={locked}
                      onChange={(e) => setPaidBefore(Number(e.target.value))}
                      className="w-56"
                    >
                      {Array.from({ length: installments }, (_, n) => n).map((n) => (
                        <option key={n} value={n}>
                          {n === 0 ? 'Nenhuma (compra nova)' : `${n} de ${installments}`}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              )}
            </div>
          ) : (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Status">
              {(id) => (
                <Select id={id} value={status} disabled={isBenefit} onChange={(e) => setStatus(e.target.value as TransactionStatus)}>
                  <option value="efetivada">{mode === 'receita' ? 'Recebido' : 'Pago'}</option>
                  <option value="pendente">Pendente</option>
                </Select>
              )}
            </Field>
            {status === 'pendente' ? (
              <Field label="Vencimento (opcional)">{(id) => <DateInput id={id} value={dueDate} onChange={setDueDate} />}</Field>
            ) : (
              <Field label="Forma de pagamento">
                {(id) => (
                  <Select
                    id={id}
                    value={paymentMethod ?? ''}
                    disabled={isBenefit}
                    onChange={(e) => setPaymentMethod((e.target.value || null) as PaymentMethod | null)}
                  >
                    <option value="">Não informado</option>
                    {PAYMENT_METHODS.filter((p) => isBenefit || p !== 'beneficio').map((p) => (
                      <option key={p} value={p}>
                        {PAYMENT_METHOD_LABELS[p]}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
          </div>
          )}

          {mode === 'despesa' && !isCard && (
            <Field label="Estabelecimento (opcional)">
              {(id) => <TextInput id={id} value={merchant} maxLength={80} onChange={(e) => setMerchant(e.target.value)} />}
            </Field>
          )}
          <Field label="Observações (opcional)">
            {(id) => <TextArea id={id} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />}
          </Field>
          {locked && (
            <p className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
              <Lock className="h-3.5 w-3.5" /> Esta compra já tem fatura com pagamento: só descrição, categoria e observações podem mudar.
            </p>
          )}
          {isCard && !locked && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Compra no cartão: não sai dinheiro da conta agora. Cada parcela entra como despesa no mês de vencimento da fatura, e o pagamento da fatura não conta de novo.
            </p>
          )}
          {isBenefit && (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Compra com benefício: reduz apenas o saldo do VA/VR, sem afetar suas contas bancárias.
            </p>
          )}
        </>
      )}

      <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
        <Button variant="secondary" onClick={onDone}>
          Cancelar
        </Button>
        {!edit && (
          <Button variant="secondary" disabled={saving} onClick={(e) => void submit(e, true)}>
            Salvar e adicionar outra
          </Button>
        )}
        <Button type="submit" disabled={saving}>
          {saving ? 'Salvando…' : 'Salvar'}
        </Button>
      </div>
    </form>
  )
}
