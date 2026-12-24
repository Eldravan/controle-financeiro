import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  CalendarClock,
  CreditCard,
  History,
  Layers,
  Lock,
  Pencil,
  Plus,
  Receipt,
  Trash2,
  Undo2,
  Wallet
} from 'lucide-react'
import { formatDateBR, formatMonthLabel } from '@shared/date'
import type { CardView, InvoiceView, PurchaseView } from '@shared/schemas/cards'
import { call } from '@renderer/lib/api'
import { cn } from '@renderer/lib/cn'
import { CategoryIcon } from '@renderer/lib/categoryIcons'
import { notifyDataChanged, useData } from '@renderer/lib/data'
import { useMoney } from '@renderer/hooks/useMoney'
import { Button, IconButton } from '@renderer/components/ui/Button'
import { Card, CardHeader } from '@renderer/components/ui/Card'
import { Badge, EmptyState, ErrorBox, StatCard, type Tone } from '@renderer/components/ui/Misc'
import { useConfirm } from '@renderer/components/ui/ConfirmDialog'
import { useToast } from '@renderer/components/ui/Toast'
import { useMovementModal } from '@renderer/features/lancamentos/MovementModal'
import { ImportStatementButton } from '@renderer/features/importar/ImportStatement'
import { CardFormModal } from './CardFormModal'
import { CreditModal, type CreditTarget } from './CreditModal'
import { PayInvoiceModal, type PayTarget } from './PayInvoiceModal'

const shortMonth = (key: string): string => `${formatMonthLabel(key).slice(0, 3).toLowerCase()}/${key.slice(2, 4)}`

export function invoiceStatusBadge(inv: InvoiceView): { tone: Tone; label: string } {
  if (inv.status === 'paga') return { tone: 'green', label: 'Paga' }
  if (inv.overdue) return { tone: 'red', label: 'Vencida' }
  if (inv.status === 'fechada') return { tone: 'amber', label: inv.paidCents > 0 ? 'Fechada · paga em parte' : 'Fechada' }
  return { tone: 'blue', label: 'Aberta' }
}

export function CardsPage(): ReactNode {
  const money = useMoney()
  const confirm = useConfirm()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const { data, error } = useData(() => call('cards:list'), [])
  const [form, setForm] = useState<{ open: boolean; card?: CardView }>({ open: false })

  const cards = data ?? []
  const active = cards.filter((c) => !c.archived)
  const selectedId = Number(params.get('cartao')) || active[0]?.id || cards[0]?.id
  const selected = cards.find((c) => c.id === selectedId)
  const select = (id: number): void => setParams({ cartao: String(id) }, { replace: true })

  if (error) return <ErrorBox message={error} />
  if (!data) return null

  const totals = active.reduce(
    (t, c) => ({
      limit: t.limit + c.limitCents,
      committed: t.committed + c.committedCents,
      closed: t.closed + c.closedUnpaidCents,
      current: t.current + c.currentInvoiceCents
    }),
    { limit: 0, committed: 0, closed: 0, current: 0 }
  )

  const run = async (action: () => Promise<unknown>, success: string): Promise<void> => {
    try {
      await action()
      toast.success(success)
      notifyDataChanged()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const removeCard = async (c: CardView): Promise<void> => {
    const ok = await confirm({
      title: 'Excluir cartão',
      message: (
        <>
          Excluir o cartão <strong>{c.name}</strong>? Esta ação não pode ser desfeita.
        </>
      ),
      confirmLabel: 'Excluir',
      danger: true
    })
    if (ok) {
      await run(() => call('cards:delete', { id: c.id }), 'Cartão excluído.')
      setParams({}, { replace: true })
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          A compra é a despesa; o pagamento da fatura só quita o que já foi gasto.
        </p>
        <div className="flex flex-wrap gap-2">
          {cards.length > 0 && <ImportStatementButton cardId={selected?.id} />}
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setForm({ open: true })}>
            Novo cartão
          </Button>
        </div>
      </div>

      {cards.length === 0 ? (
        <Card>
          <EmptyState
            icon={<CreditCard className="h-5 w-5" />}
            title="Nenhum cartão cadastrado"
            description="Cadastre seus cartões com limite, fechamento e vencimento para acompanhar faturas e parcelamentos."
            action={
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => setForm({ open: true })}>
                Cadastrar cartão
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatCard label="Limite total" value={money(totals.limit)} icon={<CreditCard className="h-4 w-4" />} />
            <StatCard
              label="Limite disponível"
              value={money(totals.limit - totals.committed)}
              tone={totals.limit - totals.committed < 0 ? 'negative' : 'positive'}
              icon={<Wallet className="h-4 w-4" />}
              hint={`${money(totals.committed)} comprometido, inclusive parcelas futuras`}
            />
            <StatCard label="Faturas atuais" value={money(totals.current)} icon={<CalendarClock className="h-4 w-4" />} hint="Em aberto, recebendo compras" />
            <StatCard
              label="Fechadas a pagar"
              value={money(totals.closed)}
              tone={totals.closed > 0 ? 'negative' : 'neutral'}
              icon={<Receipt className="h-4 w-4" />}
            />
          </div>

          <div className="flex gap-3 overflow-x-auto pb-1">
            {cards.map((c) => (
              <CardTile key={c.id} card={c} selected={c.id === selected?.id} onClick={() => select(c.id)} />
            ))}
          </div>

          {selected && (
            <CardDetail
              key={selected.id}
              card={selected}
              onEdit={() => setForm({ open: true, card: selected })}
              onArchive={(flag) =>
                void run(() => call('cards:archive', { id: selected.id, archived: flag }), flag ? 'Cartão arquivado.' : 'Cartão reativado.')
              }
              onDelete={() => void removeCard(selected)}
            />
          )}
        </>
      )}

      <CardFormModal open={form.open} card={form.card} onClose={() => setForm({ open: false })} />
    </div>
  )
}

function CardTile({ card, selected, onClick }: { card: CardView; selected: boolean; onClick: () => void }): ReactNode {
  const money = useMoney()
  const used = card.limitCents > 0 ? Math.min(100, (card.committedCents / card.limitCents) * 100) : card.committedCents > 0 ? 100 : 0
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={cn(
        'w-64 shrink-0 rounded-xl border bg-white p-4 text-left shadow-sm transition-all dark:bg-slate-900',
        selected ? 'border-blue-500 ring-2 ring-blue-500/30' : 'border-slate-200 hover:border-slate-300 dark:border-slate-800 dark:hover:border-slate-700',
        card.archived && 'opacity-60'
      )}
    >
      <div className="flex items-center gap-2.5">
        <span className="inline-flex h-8 w-11 items-center justify-center rounded-md text-white" style={{ backgroundColor: card.color }}>
          <CreditCard className="h-4 w-4" />
        </span>
        <div className="min-w-0">
          <div className="truncate font-medium">{card.name}</div>
          <div className="truncate text-xs text-slate-500 dark:text-slate-400">
            {card.archived ? 'Arquivado' : `Fecha dia ${card.closingDay} · vence dia ${card.dueDay}`}
          </div>
        </div>
      </div>
      <div className="mt-3 flex items-baseline justify-between text-xs text-slate-500 dark:text-slate-400">
        <span>Disponível</span>
        <span className={cn('text-sm font-semibold tabular-nums', card.availableCents < 0 ? 'text-despesa' : 'text-slate-900 dark:text-slate-100')}>
          {money(card.availableCents)}
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
        <div
          className={cn('h-full rounded-full', used >= 90 ? 'bg-red-500' : used >= 70 ? 'bg-amber-500' : 'bg-blue-500')}
          style={{ width: `${used}%` }}
        />
      </div>
      <div className="mt-1 text-right text-xs text-slate-500 tabular-nums dark:text-slate-400">de {money(card.limitCents)}</div>
    </button>
  )
}

function CardDetail({
  card,
  onEdit,
  onArchive,
  onDelete
}: {
  card: CardView
  onEdit: () => void
  onArchive: (archived: boolean) => void
  onDelete: () => void
}): ReactNode {
  const money = useMoney()
  const navigate = useNavigate()
  const confirm = useConfirm()
  const toast = useToast()
  const openMovement = useMovementModal()
  const { data, error } = useData(
    () => Promise.all([call('cards:invoices', { cardId: card.id }), call('cards:purchases', { cardId: card.id })]),
    [card.id]
  )
  const invoices = data?.[0] ?? []
  const purchases = data?.[1] ?? []

  // Fatura exibida: a atual por padrão; senão a primeira em aberto mais próxima.
  const [month, setMonth] = useState<string | null>(null)
  const defaultMonth = useMemo(() => {
    const unpaidClosed = invoices.find((i) => i.status === 'fechada')
    return unpaidClosed?.referenceMonth ?? card.currentInvoiceMonth
  }, [invoices, card.currentInvoiceMonth])
  const shownMonth = month ?? defaultMonth
  const shown = invoices.find((i) => i.referenceMonth === shownMonth)
  const [pay, setPay] = useState<PayTarget | null>(null)
  const [credit, setCredit] = useState<CreditTarget | null>(null)

  const detail = useData(() => (shown ? call('cards:invoice', { invoiceId: shown.id }) : Promise.resolve(null)), [shown?.id])

  // Se a fatura escolhida deixou de existir (ex.: compra excluída), volta ao padrão.
  useEffect(() => {
    if (month && data && !invoices.some((i) => i.referenceMonth === month) && month !== card.currentInvoiceMonth) setMonth(null)
  }, [month, data, invoices, card.currentInvoiceMonth])

  const run = async (action: () => Promise<unknown>, success: string): Promise<void> => {
    try {
      await action()
      toast.success(success)
      notifyDataChanged()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const editPurchase = (purchaseId: number): void => {
    const p = purchases.find((x) => x.id === purchaseId)
    if (p) openMovement({ editPurchase: p })
  }

  const deletePurchase = async (p: PurchaseView): Promise<void> => {
    const ok = await confirm({
      title: 'Excluir compra',
      message:
        p.installmentCount > 1 ? (
          <>
            Excluir <strong>{p.description}</strong>? As {p.installmentCount - p.paidInstallmentsBefore} parcelas lançadas saem de todas as faturas.
          </>
        ) : (
          <>
            Excluir <strong>{p.description}</strong> da fatura?
          </>
        ),
      confirmLabel: 'Excluir',
      danger: true
    })
    if (ok) await run(() => call('purchases:delete', { id: p.id }), 'Compra excluída.')
  }

  const deletePayment = async (id: number): Promise<void> => {
    const ok = await confirm({
      title: 'Excluir pagamento',
      message: <>Excluir este pagamento? O valor volta para a conta e a fatura fica em aberto de novo.</>,
      confirmLabel: 'Excluir',
      danger: true
    })
    if (ok) await run(() => call('invoices:deletePayment', { id }), 'Pagamento excluído.')
  }

  const deleteCredit = async (id: number, description: string): Promise<void> => {
    const ok = await confirm({
      title: 'Excluir estorno',
      message: (
        <>
          Excluir o estorno <strong>{description}</strong>? A fatura volta a cobrar esse valor.
        </>
      ),
      confirmLabel: 'Excluir',
      danger: true
    })
    if (ok) await run(() => call('invoices:deleteCredit', { id }), 'Estorno excluído.')
  }

  // Abas de faturas: todas as existentes + a atual (mesmo vazia), em ordem.
  const months = Array.from(new Set([...invoices.map((i) => i.referenceMonth), card.currentInvoiceMonth])).sort()
  const ongoing = purchases.filter((p) => p.installmentCount > 1 && p.remainingInstallments > 0)

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <span className="h-8 w-1.5 rounded-full" style={{ backgroundColor: card.color }} />
            <div>
              <h2 className="font-semibold">{card.name}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {card.institution ? `${card.institution} · ` : ''}Limite {money(card.limitCents)} · fecha dia {card.closingDay}, vence dia {card.dueDay}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {!card.archived && (
              <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => openMovement({ mode: 'despesa', cardId: card.id })}>
                Nova compra
              </Button>
            )}
            {!card.archived && (
              <Button size="sm" variant="secondary" icon={<Undo2 className="h-4 w-4" />} onClick={() => setCredit({ card, month: shownMonth })}>
                Estorno
              </Button>
            )}
            <IconButton label="Ver no histórico" onClick={() => navigate(`/lancamentos?cartao=${card.id}`)}>
              <History className="h-4 w-4" />
            </IconButton>
            <IconButton label="Editar cartão" onClick={onEdit}>
              <Pencil className="h-4 w-4" />
            </IconButton>
            {card.archived ? (
              <IconButton label="Reativar" onClick={() => onArchive(false)}>
                <ArchiveRestore className="h-4 w-4" />
              </IconButton>
            ) : card.purchaseCount > 0 ? (
              <IconButton label="Arquivar" onClick={() => onArchive(true)}>
                <Archive className="h-4 w-4" />
              </IconButton>
            ) : (
              <IconButton label="Excluir cartão" className="hover:text-red-600" onClick={onDelete}>
                <Trash2 className="h-4 w-4" />
              </IconButton>
            )}
          </div>
        </div>

        {error && <div className="p-4"><ErrorBox message={error} /></div>}

        <div className="flex gap-1 overflow-x-auto border-b border-slate-100 px-3 py-2 dark:border-slate-800" role="tablist" aria-label="Faturas">
          {months.map((m) => {
            const inv = invoices.find((i) => i.referenceMonth === m)
            const active = m === shownMonth
            return (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMonth(m)}
                className={cn(
                  'shrink-0 rounded-lg px-3 py-1.5 text-left text-xs transition-colors',
                  active ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                )}
              >
                <div className="font-medium">
                  {shortMonth(m)}
                  {m === card.currentInvoiceMonth && <span className="ml-1 text-[10px] uppercase opacity-70">atual</span>}
                </div>
                <div className={cn('tabular-nums', inv?.overdue && 'text-despesa')}>{money(inv?.totalCents ?? 0)}</div>
              </button>
            )
          })}
        </div>

        <InvoiceSummary
          invoice={shown}
          month={shownMonth}
          onPay={shown && shown.remainingCents > 0 ? () => setPay({ card, invoice: shown }) : undefined}
        />

        {detail.data && detail.data.items.length > 0 ? (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-y border-slate-100 text-left text-xs font-medium tracking-wide text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
                <th className="py-2.5 pr-3 pl-5">Compra</th>
                <th className="px-3 py-2.5">Descrição</th>
                <th className="px-3 py-2.5">Parcela</th>
                <th className="px-3 py-2.5 text-right">Valor</th>
                <th className="py-2.5 pr-4 pl-3" />
              </tr>
            </thead>
            <tbody>
              {detail.data.items.map((it) => {
                const p = purchases.find((x) => x.id === it.purchaseId)
                return (
                  <tr key={it.installmentId} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-3 pr-3 pl-5 whitespace-nowrap text-slate-600 tabular-nums dark:text-slate-300">{formatDateBR(it.purchaseDate)}</td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-3">
                        <CategoryIcon icon={it.categoryIcon} color={it.categoryColor} />
                        <div className="min-w-0">
                          <div className="truncate font-medium">{it.description}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400">{it.categoryName}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-slate-600 tabular-nums dark:text-slate-300">{it.count > 1 ? `${it.number}/${it.count}` : 'À vista'}</td>
                    <td className="px-3 py-3 text-right font-semibold whitespace-nowrap text-despesa tabular-nums">{money(it.amountCents)}</td>
                    <td className="py-3 pr-4 pl-3">
                      <div className="flex items-center justify-end gap-0.5">
                        {p?.locked && (
                          <span title="Compra com fatura paga: só descrição e categoria podem mudar" className="px-1 text-slate-400">
                            <Lock className="h-3.5 w-3.5" />
                          </span>
                        )}
                        <IconButton label="Editar compra" onClick={() => editPurchase(it.purchaseId)}>
                          <Pencil className="h-4 w-4" />
                        </IconButton>
                        {p && !p.locked && (
                          <IconButton label="Excluir compra" className="hover:text-red-600" onClick={() => void deletePurchase(p)}>
                            <Trash2 className="h-4 w-4" />
                          </IconButton>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        ) : (
          !detail.data?.credits.length && <EmptyState
            icon={<Receipt className="h-5 w-5" />}
            title="Nenhuma compra nesta fatura"
            description={card.archived ? undefined : 'Use "Nova compra" ou o botão Nova movimentação (Ctrl+N) escolhendo este cartão em "Pago com".'}
          />
        )}

        {detail.data && detail.data.credits.length > 0 && (
          <div className="border-t border-slate-100 px-5 py-3 dark:border-slate-800">
            <div className="mb-1.5 text-xs font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">Estornos</div>
            <ul className="space-y-1">
              {detail.data.credits.map((k) => (
                <li key={k.id} className="flex items-center justify-between gap-3 text-sm">
                  <span className="flex min-w-0 items-center gap-2">
                    <CategoryIcon icon={k.categoryIcon} color={k.categoryColor} size="sm" />
                    <span className="truncate">
                      {formatDateBR(k.date)} · {k.description} · <span className="text-slate-500 dark:text-slate-400">{k.categoryName}</span>
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-1">
                    <span className="font-medium text-receita tabular-nums">− {money(k.amountCents)}</span>
                    <IconButton label="Excluir estorno" className="hover:text-red-600" onClick={() => void deleteCredit(k.id, k.description)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </IconButton>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {detail.data && detail.data.payments.length > 0 && (
          <div className="border-t border-slate-100 px-5 py-3 dark:border-slate-800">
            <div className="mb-1.5 text-xs font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">Pagamentos</div>
            <ul className="space-y-1">
              {detail.data.payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 text-sm">
                  <span>
                    {formatDateBR(p.date)} · {p.accountName}
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="font-medium text-info tabular-nums">{money(p.amountCents)}</span>
                    <IconButton label="Excluir pagamento" className="hover:text-red-600" onClick={() => void deletePayment(p.id)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </IconButton>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      {ongoing.length > 0 && (
        <Card>
          <CardHeader title="Parcelamentos em andamento" description="Compras parceladas com parcelas ainda a pagar neste cartão." />
          <table className="w-full text-sm">
            <tbody>
              {ongoing.map((p) => (
                <tr key={p.id} className="border-t border-slate-100 dark:border-slate-800">
                  <td className="py-3 pr-3 pl-5">
                    <div className="flex items-center gap-3">
                      <CategoryIcon icon={p.categoryIcon} color={p.categoryColor} size="sm" />
                      <div className="min-w-0">
                        <div className="truncate font-medium">{p.description}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          Compra em {formatDateBR(p.purchaseDate)} · {p.installmentCount}x de {money(Math.round(p.totalCents / p.installmentCount))}
                          {p.paidInstallmentsBefore > 0 && ` · ${p.paidInstallmentsBefore} de ${p.installmentCount} pagas antes do app`}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex items-center gap-2">
                      <Layers className="h-4 w-4 text-slate-400" />
                      <span className="text-slate-600 tabular-nums dark:text-slate-300">
                        {p.installmentCount - p.remainingInstallments}/{p.installmentCount} pagas
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-32 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-violet-500"
                        style={{ width: `${((p.installmentCount - p.remainingInstallments) / p.installmentCount) * 100}%` }}
                      />
                    </div>
                  </td>
                  <td className="py-3 pr-5 pl-3 text-right">
                    <div className="font-semibold tabular-nums">{money(p.remainingCents)}</div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">restante de {money(p.totalCents)}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <PayInvoiceModal target={pay} onClose={() => setPay(null)} />
      <CreditModal target={credit} onClose={() => setCredit(null)} />
    </div>
  )
}

function InvoiceSummary({ invoice, month, onPay }: { invoice?: InvoiceView; month: string; onPay?: () => void }): ReactNode {
  const money = useMoney()
  if (!invoice) {
    return (
      <div className="px-5 py-4 text-sm text-slate-500 dark:text-slate-400">
        Fatura de {formatMonthLabel(month).toLowerCase()}: <span className="font-medium">{money(0)}</span>
      </div>
    )
  }
  const badge = invoiceStatusBadge(invoice)
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
      <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            Fatura de {formatMonthLabel(invoice.referenceMonth).toLowerCase()}
            <Badge tone={badge.tone}>
              {invoice.overdue && <AlertTriangle className="h-3 w-3" />}
              {badge.label}
            </Badge>
          </div>
          <div className="mt-0.5 text-2xl font-semibold tabular-nums">{money(invoice.totalCents)}</div>
        </div>
        <Info label="Fechamento" value={formatDateBR(invoice.closingDate)} />
        <Info label="Vencimento" value={formatDateBR(invoice.dueDate)} />
        {invoice.creditsCents > 0 && <Info label="Estornos" value={`− ${money(invoice.creditsCents)}`} />}
        {invoice.carriedCents > 0 && <Info label="Crédito da anterior" value={`− ${money(invoice.carriedCents)}`} />}
        {invoice.paidCents > 0 && <Info label="Pago" value={money(invoice.paidCents)} />}
        {invoice.paidCents > 0 && invoice.remainingCents > 0 && <Info label="Restante" value={money(invoice.remainingCents)} />}
      </div>
      {onPay && (
        <Button variant={invoice.status === 'aberta' ? 'secondary' : 'primary'} icon={<Receipt className="h-4 w-4" />} onClick={onPay}>
          {invoice.status === 'aberta' ? 'Antecipar pagamento' : 'Pagar fatura'}
        </Button>
      )}
    </div>
  )
}

function Info({ label, value }: { label: string; value: string }): ReactNode {
  return (
    <div>
      <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
      <div className="mt-0.5 text-sm font-medium tabular-nums">{value}</div>
    </div>
  )
}
