import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  ArrowDownCircle,
  ArrowLeftRight,
  ArrowUpCircle,
  CheckCircle2,
  Clock,
  CreditCard,
  HandCoins,
  PiggyBank,
  Receipt,
  Inbox,
  Pencil,
  Plus,
  Scale,
  Search,
  SlidersHorizontal,
  Ticket,
  Trash2,
  X
} from 'lucide-react'
import { addDays, formatDateBR, formatMonthLabel, todayIso } from '@shared/date'
import { PAYMENT_METHOD_LABELS, statusLabel } from '@shared/domain'
import type { AccountView, MovementFilter, MovementRow, MovementType } from '@shared/schemas/finance'
import { call } from '@renderer/lib/api'
import { cn } from '@renderer/lib/cn'
import { CategoryIcon } from '@renderer/lib/categoryIcons'
import { notifyDataChanged, useData } from '@renderer/lib/data'
import { useMoney } from '@renderer/hooks/useMoney'
import { useFinancialMonth } from '@renderer/hooks/useFinancialMonth'
import { Button, IconButton } from '@renderer/components/ui/Button'
import { Card } from '@renderer/components/ui/Card'
import { DateInput, Select, TextInput } from '@renderer/components/ui/Form'
import { Badge, EmptyState, ErrorBox, MonthNavigator, StatCard } from '@renderer/components/ui/Misc'
import { SegmentedControl } from '@renderer/components/ui/Controls'
import { useConfirm } from '@renderer/components/ui/ConfirmDialog'
import { useToast } from '@renderer/components/ui/Toast'
import { BenefitCreditModal, type BenefitCreditTarget } from '@renderer/features/contas/BenefitCreditModal'
import { ImportStatementButton } from '@renderer/features/importar/ImportStatement'
import { useMovementModal } from './MovementModal'
import { SettleModal } from './SettleModal'

const TYPE_OPTIONS: Array<{ value: '' | MovementType; label: string }> = [
  { value: '', label: 'Todos os tipos' },
  { value: 'receita', label: 'Receitas' },
  { value: 'despesa', label: 'Despesas (conta/espécie/VA)' },
  { value: 'cartao', label: 'Compras no cartão' },
  { value: 'transferencia', label: 'Transferências' },
  { value: 'pagamento_fatura', label: 'Pagamentos de fatura' },
  { value: 'pagamento_divida', label: 'Pagamentos de dívidas' },
  { value: 'investimento', label: 'Aplicações e resgates' },
  { value: 'credito_beneficio', label: 'Créditos de VA/VR' },
  { value: 'ajuste', label: 'Ajustes de saldo' }
]

type TxRow = Extract<MovementRow, { source: 'transacao' }>

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

export function TransactionsPage(): ReactNode {
  const money = useMoney()
  const confirm = useConfirm()
  const toast = useToast()
  const openMovement = useMovementModal()
  const [params, setParams] = useSearchParams()
  const { month, setMonth, period } = useFinancialMonth()

  // Vindo do painel ("Próximos vencimentos"): pendentes de um intervalo maior.
  const pendingParam = params.get('status') === 'pendente'
  const [periodMode, setPeriodMode] = useState<'mes' | 'personalizado'>(pendingParam ? 'personalizado' : 'mes')
  const [customStart, setCustomStart] = useState(pendingParam ? addDays(period.start, -365) : period.start)
  const [customEnd, setCustomEnd] = useState(pendingParam ? addDays(period.end, 62) : period.end)
  const [type, setType] = useState<'' | MovementType>('')
  const [status, setStatus] = useState<'' | 'efetivada' | 'pendente'>(pendingParam ? 'pendente' : '')
  const categoryParam = Number(params.get('categoria'))
  const [categoryId, setCategoryId] = useState<number | ''>(categoryParam > 0 ? categoryParam : '')
  const accountParam = Number(params.get('conta'))
  const cardParam = Number(params.get('cartao'))
  // Origem: conta ("a12") ou cartão ("c3").
  const [source, setSource] = useState<string>(accountParam > 0 ? `a${accountParam}` : cardParam > 0 ? `c${cardParam}` : '')
  const accountId = source.startsWith('a') ? Number(source.slice(1)) : undefined
  const cardId = source.startsWith('c') ? Number(source.slice(1)) : undefined
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebounced(search, 250)

  const [settling, setSettling] = useState<TxRow | null>(null)
  const [crediting, setCrediting] = useState<BenefitCreditTarget | null>(null)

  const filter = useMemo<MovementFilter>(() => {
    const p = periodMode === 'mes' ? period : { start: customStart, end: customEnd }
    return {
      start: p.start || undefined,
      end: p.end || undefined,
      types: type ? [type] : undefined,
      status: status || undefined,
      categoryId: categoryId || undefined,
      accountId,
      cardId,
      search: debouncedSearch.trim() || undefined
    }
  }, [periodMode, period, customStart, customEnd, type, status, categoryId, accountId, cardId, debouncedSearch])

  const lists = useData(() => Promise.all([call('accounts:list'), call('categories:list'), call('cards:list')]), [])
  const rows = useData(() => Promise.all([call('movements:list', filter), call('movements:summary', filter)]), [filter])

  const accounts = lists.data?.[0] ?? []
  const categories = lists.data?.[1] ?? []
  const cards = lists.data?.[2] ?? []
  const hasFilters = !!(type || status || categoryId || source || search)

  const clearFilters = (): void => {
    setType('')
    setStatus('')
    setCategoryId('')
    setSource('')
    setSearch('')
    if (params.size > 0) setParams({})
  }

  const remove = async (row: MovementRow): Promise<void> => {
    const message =
      row.source === 'cartao' ? (
        row.installmentCount > 1 ? (
          <>
            Excluir a compra "{row.description}" inteira? As {row.installmentCount - row.paidInstallmentsBefore} parcelas lançadas serão removidas das faturas. Esta ação não pode ser desfeita.
          </>
        ) : (
          <>Excluir a compra "{row.description}"? Ela será removida da fatura. Esta ação não pode ser desfeita.</>
        )
      ) : row.source === 'estorno_cartao' ? (
        <>Excluir o estorno "{row.description}"? A fatura volta a cobrar esse valor.</>
      ) : row.source === 'pagamento_fatura' ? (
        <>Excluir este pagamento de fatura? O valor volta para a conta {row.account.name} e a fatura fica em aberto de novo.</>
      ) : row.source === 'investimento' ? (
        <>
          Excluir {row.direction === 'aplicacao' ? 'esta aplicação' : 'este resgate'} em "{row.investment.name}"? O valor do investimento
          {row.account ? ` e o saldo de ${row.account.name}` : ''} serão recalculados.
        </>
      ) : row.source === 'pagamento_divida' ? (
        <>Excluir este pagamento de "{row.debt.name}"? O saldo devedor e a conta serão recalculados.</>
      ) : (
        <>
          Excluir {row.source === 'transferencia' ? 'esta transferência' : `"${row.description}"`}? Os saldos serão recalculados. Esta ação não pode
          ser desfeita.
        </>
      )
    const ok = await confirm({ title: 'Excluir movimentação', message, confirmLabel: 'Excluir', danger: true })
    if (!ok) return
    try {
      if (row.source === 'transferencia') await call('transfers:delete', { id: row.id })
      else if (row.source === 'cartao') await call('purchases:delete', { id: row.purchaseId })
      else if (row.source === 'estorno_cartao') await call('invoices:deleteCredit', { id: row.id })
      else if (row.source === 'pagamento_fatura') await call('invoices:deletePayment', { id: row.id })
      else if (row.source === 'pagamento_divida') await call('debts:deletePayment', { id: row.id })
      else if (row.source === 'investimento') await call('investments:deleteTransaction', { id: row.id })
      else await call('transactions:delete', { id: row.id })
      toast.success('Movimentação excluída.')
      notifyDataChanged()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const edit = async (row: MovementRow): Promise<void> => {
    if (row.source === 'cartao') {
      try {
        const purchase = (await call('cards:purchases', { cardId: row.card.id })).find((p) => p.id === row.purchaseId)
        if (purchase) openMovement({ editPurchase: purchase })
      } catch (e) {
        toast.error((e as Error).message)
      }
      return
    }
    if (row.source === 'estorno_cartao' || row.source === 'pagamento_fatura' || row.source === 'pagamento_divida' || row.source === 'investimento') return
    if (row.source === 'transferencia' || row.kind === 'receita' || row.kind === 'despesa') {
      openMovement({ edit: row })
    } else if (row.kind === 'credito_beneficio' && row.account) {
      const acc = accounts.find((a: AccountView) => a.id === row.account!.id)
      if (acc) setCrediting({ account: acc, edit: { id: row.id, amountCents: row.amountCents, date: row.date, description: row.description } })
    }
  }

  const today = todayIso()
  const error = lists.error ?? rows.error
  const [list, summary] = rows.data ?? [[], null]

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedControl
            label="Período"
            value={periodMode}
            onChange={(m) => {
              if (m === 'personalizado') {
                setCustomStart(period.start)
                setCustomEnd(period.end)
              }
              setPeriodMode(m)
            }}
            options={[
              { value: 'mes', label: 'Mês' },
              { value: 'personalizado', label: 'Personalizado' }
            ]}
          />
          {periodMode === 'mes' ? (
            <MonthNavigator month={month} onChange={setMonth} period={period} />
          ) : (
            <div className="flex items-center gap-2">
              <DateInput value={customStart} onChange={setCustomStart} className="w-40" aria-label="Data inicial" />
              <span className="text-sm text-slate-500">até</span>
              <DateInput value={customEnd} onChange={setCustomEnd} className="w-40" aria-label="Data final" />
            </div>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <ImportStatementButton />
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => openMovement()}>
            Nova movimentação
          </Button>
        </div>
      </div>

      {summary && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
          <StatCard label="Receitas" value={money(summary.incomeCents)} tone="positive" icon={<ArrowUpCircle className="h-4 w-4" />} />
          <StatCard
            label="Despesas"
            value={money(summary.expenseCents)}
            tone="negative"
            icon={<ArrowDownCircle className="h-4 w-4" />}
            hint={summary.cardExpenseCents > 0 ? `${money(summary.cardExpenseCents)} em parcelas de cartão` : 'Contas, espécie e cartões'}
          />
          <StatCard
            label="Saldo do período"
            value={money(summary.balanceCents)}
            tone={summary.balanceCents > 0 ? 'positive' : summary.balanceCents < 0 ? 'negative' : 'neutral'}
            icon={<Scale className="h-4 w-4" />}
            hint={summary.debtPaymentCents > 0 ? `Inclui ${money(summary.debtPaymentCents)} pagos em dívidas` : undefined}
          />
          <StatCard label="Consumo com VA/VR" value={money(summary.benefitExpenseCents)} tone="benefit" icon={<Ticket className="h-4 w-4" />} hint="Fora do saldo bancário" />
          <StatCard
            label="Pendentes"
            value={String(summary.pendingCount)}
            icon={<Clock className="h-4 w-4" />}
            hint={
              summary.pendingCount > 0 ? (
                <>
                  A pagar {money(summary.pendingExpenseCents)} · a receber {money(summary.pendingIncomeCents)}
                </>
              ) : (
                'Nada pendente'
              )
            }
          />
        </div>
      )}

      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-56 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <TextInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Pesquisar descrição, estabelecimento…" className="pl-9" />
          </div>
          <Select value={type} onChange={(e) => setType(e.target.value as '' | MovementType)} className="w-auto" aria-label="Tipo">
            {TYPE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value as '' | 'efetivada' | 'pendente')} className="w-auto" aria-label="Status">
            <option value="">Todos os status</option>
            <option value="efetivada">Pagos/recebidos</option>
            <option value="pendente">Pendentes</option>
          </Select>
          <Select value={categoryId} onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : '')} className="w-auto" aria-label="Categoria">
            <option value="">Todas as categorias</option>
            <optgroup label="Despesas">
              {categories
                .filter((c) => c.kind === 'despesa')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </optgroup>
            <optgroup label="Receitas">
              {categories
                .filter((c) => c.kind === 'receita')
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </optgroup>
          </Select>
          <Select value={source} onChange={(e) => setSource(e.target.value)} className="w-auto" aria-label="Conta ou cartão">
            <option value="">Todas as contas e cartões</option>
            <optgroup label="Contas">
              {accounts.map((a) => (
                <option key={a.id} value={`a${a.id}`}>
                  {a.name}
                  {a.archived ? ' (arquivada)' : ''}
                </option>
              ))}
            </optgroup>
            {cards.length > 0 && (
              <optgroup label="Cartões de crédito">
                {cards.map((c) => (
                  <option key={c.id} value={`c${c.id}`}>
                    {c.name}
                    {c.archived ? ' (arquivado)' : ''}
                  </option>
                ))}
              </optgroup>
            )}
          </Select>
          {hasFilters && (
            <Button variant="ghost" size="sm" icon={<X className="h-4 w-4" />} onClick={clearFilters}>
              Limpar
            </Button>
          )}
        </div>
      </Card>

      {error && <ErrorBox message={error} />}

      <Card className="overflow-hidden">
        {list.length === 0 ? (
          <EmptyState
            icon={<Inbox className="h-5 w-5" />}
            title={hasFilters ? 'Nenhuma movimentação encontrada' : 'Nenhuma movimentação neste período'}
            description={hasFilters ? 'Tente ajustar os filtros.' : 'Registre receitas, despesas e transferências pelo botão Nova movimentação (Ctrl+N).'}
          />
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100 text-left text-xs font-medium tracking-wide text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
                <th className="py-2.5 pr-3 pl-5">Data</th>
                <th className="px-3 py-2.5">Descrição</th>
                <th className="px-3 py-2.5">Conta</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-3 py-2.5 text-right">Valor</th>
                <th className="py-2.5 pr-4 pl-3" />
              </tr>
            </thead>
            <tbody>
              {list.map((row) => (
                <tr key={`${row.source}-${row.id}`} className="border-t border-slate-100 hover:bg-slate-50/60 dark:border-slate-800 dark:hover:bg-slate-800/30">
                  <td className="py-3 pr-3 pl-5 whitespace-nowrap text-slate-600 tabular-nums dark:text-slate-300">{formatDateBR(row.date)}</td>
                  <td className="px-3 py-3">
                    <RowDescription row={row} />
                  </td>
                  <td className="px-3 py-3">
                    {row.source === 'transferencia' ? (
                      <span className="flex items-center gap-1.5 whitespace-nowrap">
                        <AccountDot color={row.fromAccount.color} />
                        {row.fromAccount.name}
                        <ArrowLeftRight className="h-3 w-3 text-slate-400" />
                        <AccountDot color={row.toAccount.color} />
                        {row.toAccount.name}
                      </span>
                    ) : row.source === 'cartao' || row.source === 'estorno_cartao' ? (
                      <span className="flex items-center gap-1.5 whitespace-nowrap">
                        <CreditCard className="h-3.5 w-3.5" style={{ color: row.card.color }} />
                        {row.card.name}
                      </span>
                    ) : row.account ? (
                      <span className="flex items-center gap-1.5 whitespace-nowrap">
                        <AccountDot color={row.account.color} />
                        {row.account.name}
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <RowStatus row={row} today={today} />
                  </td>
                  <td className={cn('px-3 py-3 text-right font-semibold whitespace-nowrap tabular-nums', amountClass(row))}>{signedAmount(row, money)}</td>
                  <td className="py-3 pr-4 pl-3">
                    <div className="flex items-center justify-end gap-0.5">
                      {row.source === 'transacao' && row.status === 'pendente' && (
                        <IconButton label={row.kind === 'receita' ? 'Confirmar recebimento' : 'Confirmar pagamento'} className="hover:text-green-600" onClick={() => setSettling(row)}>
                          <CheckCircle2 className="h-4 w-4" />
                        </IconButton>
                      )}
                      {(row.source === 'transacao' ? row.kind !== 'ajuste' : row.source === 'transferencia' || row.source === 'cartao') && (
                        <IconButton label={row.source === 'cartao' ? 'Editar compra' : 'Editar'} onClick={() => void edit(row)}>
                          <Pencil className="h-4 w-4" />
                        </IconButton>
                      )}
                      <IconButton label="Excluir" className="hover:text-red-600" onClick={() => void remove(row)}>
                        <Trash2 className="h-4 w-4" />
                      </IconButton>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {list.length > 0 && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {list.length} {list.length === 1 ? 'movimentação' : 'movimentações'}. Compras no cartão aparecem no vencimento da fatura de cada parcela. Transferências, pagamentos de fatura, aplicações e resgates, ajustes e créditos de VA/VR não entram nos totais de receitas e despesas.
        </p>
      )}

      <SettleModal row={settling} onClose={() => setSettling(null)} />
      <BenefitCreditModal target={crediting} onClose={() => setCrediting(null)} />
    </div>
  )
}

function AccountDot({ color }: { color: string }): ReactNode {
  return <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
}

function SpecialIcon({ className, children }: { className: string; children: ReactNode }): ReactNode {
  return <span className={cn('inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full', className)}>{children}</span>
}

function RowDescription({ row }: { row: MovementRow }): ReactNode {
  if (row.source === 'cartao') {
    return (
      <div className="flex items-center gap-3">
        <CategoryIcon icon={row.category.icon} color={row.category.color} />
        <div className="min-w-0">
          <div className="truncate font-medium">
            {row.description}
            {row.installmentCount > 1 && (
              <span className="ml-1.5 text-xs font-normal text-slate-500 dark:text-slate-400">
                {row.installmentNumber}/{row.installmentCount}
              </span>
            )}
          </div>
          <div className="truncate text-xs text-slate-500 dark:text-slate-400">
            {row.category.name} · compra em {formatDateBR(row.purchaseDate)}
            {row.paidInstallmentsBefore > 0 && ` · ${row.paidInstallmentsBefore} de ${row.installmentCount} pagas antes do app`}
          </div>
        </div>
      </div>
    )
  }
  if (row.source === 'estorno_cartao') {
    return (
      <div className="flex items-center gap-3">
        <CategoryIcon icon={row.category.icon} color={row.category.color} />
        <div className="min-w-0">
          <div className="truncate font-medium" title={row.notes ?? undefined}>
            {row.description}
          </div>
          <div className="truncate text-xs text-slate-500 dark:text-slate-400">
            {row.category.name} · estorno em {formatDateBR(row.creditDate)}
          </div>
        </div>
      </div>
    )
  }
  if (row.source === 'pagamento_fatura') {
    return (
      <div className="flex items-center gap-3">
        <SpecialIcon className="bg-violet-50 text-violet-600 dark:bg-violet-500/10 dark:text-violet-300">
          <Receipt className="h-[18px] w-[18px]" />
        </SpecialIcon>
        <div className="min-w-0">
          <div className="truncate font-medium">Pagamento da fatura {row.card.name}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400">Fatura de {formatMonthLabel(row.invoiceMonth).toLowerCase()}</div>
        </div>
      </div>
    )
  }
  if (row.source === 'investimento') {
    return (
      <div className="flex items-center gap-3">
        <SpecialIcon className="bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300">
          <PiggyBank className="h-[18px] w-[18px]" />
        </SpecialIcon>
        <div className="min-w-0">
          <div className="truncate font-medium" title={row.notes ?? undefined}>
            {row.direction === 'aplicacao' ? 'Aplicação' : 'Resgate'} · {row.investment.name}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {row.account ? (row.direction === 'aplicacao' ? 'Saiu da conta para o investimento' : 'Voltou para a conta') : 'Fora das contas do app'}
          </div>
        </div>
      </div>
    )
  }
  if (row.source === 'pagamento_divida') {
    const interest = row.amountCents - row.principalCents
    return (
      <div className="flex items-center gap-3">
        <SpecialIcon className="bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300">
          <HandCoins className="h-[18px] w-[18px]" />
        </SpecialIcon>
        <div className="min-w-0">
          <div className="truncate font-medium" title={row.notes ?? undefined}>
            {row.debt.name}
            {row.installmentNumber != null && (
              <span className="ml-1.5 text-xs font-normal text-slate-500 dark:text-slate-400">parcela {row.installmentNumber}</span>
            )}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Pagamento de dívida{interest > 0 ? ' · inclui juros' : ''}
          </div>
        </div>
      </div>
    )
  }
  if (row.source === 'transferencia') {
    return (
      <div className="flex items-center gap-3">
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-50 text-info dark:bg-blue-500/10">
          <ArrowLeftRight className="h-[18px] w-[18px]" />
        </span>
        <div className="min-w-0">
          <div className="truncate font-medium">{row.description || 'Transferência'}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400">Transferência entre contas</div>
        </div>
      </div>
    )
  }
  const sub =
    row.kind === 'credito_beneficio'
      ? 'Crédito de benefício'
      : row.kind === 'ajuste'
        ? 'Ajuste de saldo'
        : [row.category?.name, row.merchant, row.paymentMethod ? PAYMENT_METHOD_LABELS[row.paymentMethod] : null].filter(Boolean).join(' · ')
  return (
    <div className="flex items-center gap-3">
      {row.category ? (
        <CategoryIcon icon={row.category.icon} color={row.category.color} />
      ) : (
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-50 text-beneficio dark:bg-amber-500/10">
          {row.kind === 'ajuste' ? <SlidersHorizontal className="h-[18px] w-[18px]" /> : <Ticket className="h-[18px] w-[18px]" />}
        </span>
      )}
      <div className="min-w-0">
        <div className="truncate font-medium" title={row.notes ?? undefined}>
          {row.description}
        </div>
        <div className="truncate text-xs text-slate-500 dark:text-slate-400">{sub}</div>
      </div>
    </div>
  )
}

function RowStatus({ row, today }: { row: MovementRow; today: string }): ReactNode {
  if (row.source === 'transferencia') return <Badge tone="blue">Transferência</Badge>
  if (row.source === 'cartao') return <Badge tone="violet">Fatura {formatMonthLabel(row.invoiceMonth).slice(0, 3).toLowerCase()}/{row.invoiceMonth.slice(2, 4)}</Badge>
  if (row.source === 'estorno_cartao') return <Badge tone="green">Estorno</Badge>
  if (row.source === 'pagamento_fatura') return <Badge tone="violet">Fatura paga</Badge>
  if (row.source === 'pagamento_divida') return <Badge tone="slate">Pago</Badge>
  if (row.source === 'investimento') return <Badge tone="green">{row.direction === 'aplicacao' ? 'Aplicação' : 'Resgate'}</Badge>
  if (row.status === 'pendente') {
    const due = row.dueDate
    const overdue = due !== null && due < today
    return (
      <Badge tone={overdue ? 'red' : 'amber'}>
        {overdue ? 'Vencido' : 'Pendente'}
        {due ? ` · ${formatDateBR(due).slice(0, 5)}` : ''}
      </Badge>
    )
  }
  if (row.account?.nature === 'beneficio' && row.kind === 'despesa') return <Badge tone="amber">Pago com VA/VR</Badge>
  return <Badge tone={row.kind === 'receita' ? 'green' : 'slate'}>{statusLabel(row.kind, row.status)}</Badge>
}

function amountClass(row: MovementRow): string {
  if (row.source === 'transferencia' || row.source === 'pagamento_fatura' || row.source === 'investimento') return 'text-info'
  if (row.source === 'estorno_cartao') return 'text-receita'
  if (row.source === 'cartao' || row.source === 'pagamento_divida') return 'text-despesa'
  if (row.status === 'pendente') return 'text-slate-500 dark:text-slate-400'
  switch (row.kind) {
    case 'receita':
      return 'text-receita'
    case 'despesa':
      return 'text-despesa'
    case 'credito_beneficio':
      return 'text-beneficio'
    default:
      return row.amountCents >= 0 ? 'text-receita' : 'text-despesa'
  }
}

function signedAmount(row: MovementRow, money: (c: number) => string): string {
  if (row.source === 'investimento') return row.direction === 'aplicacao' ? `→ ${money(row.amountCents)}` : `← ${money(row.amountCents)}`
  if (row.source === 'transferencia' || row.source === 'pagamento_fatura') return money(row.amountCents)
  if (row.source === 'cartao' || row.source === 'pagamento_divida' || row.kind === 'despesa') return `− ${money(row.amountCents)}`
  if (row.source === 'estorno_cartao') return `+ ${money(row.amountCents)}`
  if (row.kind === 'ajuste') return row.amountCents >= 0 ? `+ ${money(row.amountCents)}` : `− ${money(-row.amountCents)}`
  return `+ ${money(row.amountCents)}`
}
