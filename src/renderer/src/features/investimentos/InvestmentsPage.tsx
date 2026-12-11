import { useState, type ReactNode } from 'react'
import {
  Archive,
  ArchiveRestore,
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronDown,
  Landmark,
  LineChart,
  Pencil,
  PiggyBank,
  Plus,
  RefreshCw,
  Trash2,
  TrendingUp,
  Wallet
} from 'lucide-react'
import { formatDateBR, formatMonthLabel } from '@shared/date'
import { INVESTMENT_TYPE_LABELS, type InvestmentView } from '@shared/schemas/investments'
import { call } from '@renderer/lib/api'
import { cn } from '@renderer/lib/cn'
import { notifyDataChanged, useData } from '@renderer/lib/data'
import { useMoney } from '@renderer/hooks/useMoney'
import { Button, IconButton } from '@renderer/components/ui/Button'
import { Card, CardHeader } from '@renderer/components/ui/Card'
import { EmptyState, ErrorBox, StatCard } from '@renderer/components/ui/Misc'
import { useConfirm } from '@renderer/components/ui/ConfirmDialog'
import { useToast } from '@renderer/components/ui/Toast'
import { InvestmentFormModal, InvestmentTxModal, ValuationModal, type TxTarget } from './InvestmentModals'
import { NetWorthChart } from './NetWorthChart'

const signedMoney = (cents: number, money: (c: number) => string): string =>
  cents === 0 ? money(0) : `${cents > 0 ? '+' : '−'} ${money(Math.abs(cents))}`

const percent = (bp: number | null): string =>
  bp == null ? '—' : `${bp >= 0 ? '+' : '−'}${(Math.abs(bp) / 100).toFixed(2).replace('.', ',')}%`

export function InvestmentsPage(): ReactNode {
  const money = useMoney()
  const { data, error } = useData(
    () => Promise.all([call('investments:list'), call('investments:summary'), call('patrimony:current'), call('patrimony:history', { months: 12 })]),
    []
  )
  const [form, setForm] = useState<{ open: boolean; investment?: InvestmentView }>({ open: false })
  const [tx, setTx] = useState<TxTarget | null>(null)
  const [valuing, setValuing] = useState<InvestmentView | null>(null)
  const [showArchived, setShowArchived] = useState(false)
  const [showTable, setShowTable] = useState(false)

  if (error) return <ErrorBox message={error} />
  if (!data) return null
  const [list, summary, patrimony, history] = data
  const active = list.filter((i) => !i.archived)
  const archived = list.filter((i) => i.archived)
  const profitTone = summary.profitCents > 0 ? 'positive' : summary.profitCents < 0 ? 'negative' : 'neutral'

  const actions = { onTx: setTx, onValue: setValuing, onEdit: (i: InvestmentView) => setForm({ open: true, investment: i }) }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500 dark:text-slate-400">Aplicar e resgatar só mudam o dinheiro de lugar: não são despesa nem receita.</p>
        <Button icon={<Plus className="h-4 w-4" />} onClick={() => setForm({ open: true })}>
          Novo investimento
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Valor atual investido" value={money(summary.currentValueCents)} tone="info" icon={<PiggyBank className="h-4 w-4" />} />
        <StatCard label="Aplicado (líquido)" value={money(summary.netInvestedCents)} icon={<Wallet className="h-4 w-4" />} hint="Aplicações − resgates" />
        <StatCard
          label="Rendimento"
          value={signedMoney(summary.profitCents, money)}
          tone={profitTone}
          icon={<TrendingUp className="h-4 w-4" />}
          hint={summary.profitBp != null ? `${percent(summary.profitBp)} sobre o total aplicado` : 'Atualize o valor atual para ver'}
        />
        <StatCard
          label="Patrimônio líquido"
          value={money(patrimony.netWorthCents)}
          tone={patrimony.netWorthCents > 0 ? 'positive' : patrimony.netWorthCents < 0 ? 'negative' : 'neutral'}
          icon={<Landmark className="h-4 w-4" />}
          hint="Contas + investimentos − dívidas − cartões"
        />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Evolução do patrimônio líquido" description="Últimos 12 meses, no fim de cada mês." />
          <div className="px-3 pb-3">
            <NetWorthChart points={history} />
          </div>
          <div className="border-t border-slate-100 px-5 py-2.5 dark:border-slate-800">
            <button
              type="button"
              className="flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
              onClick={() => setShowTable((v) => !v)}
              aria-expanded={showTable}
            >
              <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', showTable && 'rotate-180')} />
              {showTable ? 'Ocultar tabela' : 'Ver em tabela'}
            </button>
            {showTable && (
              <table className="mt-2 w-full text-xs tabular-nums">
                <thead className="text-left text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-1 font-medium">Mês</th>
                    <th className="py-1 text-right font-medium">Bens</th>
                    <th className="py-1 text-right font-medium">Investimentos</th>
                    <th className="py-1 text-right font-medium">Dívidas e cartões</th>
                    <th className="py-1 text-right font-medium">Patrimônio líquido</th>
                  </tr>
                </thead>
                <tbody>
                  {[...history].reverse().map((p) => (
                    <tr key={p.month} className="border-t border-slate-100 dark:border-slate-800">
                      <td className="py-1">{formatMonthLabel(p.month)}</td>
                      <td className="py-1 text-right">{money(p.assetsCents)}</td>
                      <td className="py-1 text-right">{money(p.investmentsCents)}</td>
                      <td className="py-1 text-right">{money(p.liabilitiesCents)}</td>
                      <td className="py-1 text-right font-medium">{money(p.netWorthCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Card>

        <Card>
          <CardHeader title="Composição hoje" />
          <dl className="space-y-2 px-5 pb-5 text-sm">
            <Line label="Contas e dinheiro" value={money(patrimony.cashCents)} />
            <Line label="Benefícios (VA/VR)" value={money(patrimony.benefitCents)} />
            <Line label="Investimentos" value={money(patrimony.investmentsCents)} />
            <Line label="Bens" value={money(patrimony.assetsCents)} strong />
            <Line label="Dívidas" value={`− ${money(patrimony.debtsCents)}`} />
            <Line label="Cartões a pagar" value={`− ${money(patrimony.cardsCents)}`} />
            <div className="border-t border-slate-100 pt-2 dark:border-slate-800">
              <Line label="Patrimônio líquido" value={money(patrimony.netWorthCents)} strong />
            </div>
          </dl>
          {summary.byType.length > 0 && (
            <div className="border-t border-slate-100 px-5 py-4 dark:border-slate-800">
              <div className="mb-2 text-xs font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">Por tipo de investimento</div>
              <ul className="space-y-2">
                {summary.byType.map((b) => (
                  <li key={b.type}>
                    <div className="flex justify-between text-xs">
                      <span>{INVESTMENT_TYPE_LABELS[b.type]}</span>
                      <span className="text-slate-500 tabular-nums dark:text-slate-400">
                        {money(b.currentValueCents)} · {b.percent.toFixed(0)}%
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 rounded-full bg-slate-100 dark:bg-slate-800">
                      <div className="h-full rounded-full bg-blue-600 dark:bg-blue-400" style={{ width: `${Math.max(2, b.percent)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      </div>

      {list.length === 0 ? (
        <Card>
          <EmptyState
            icon={<LineChart className="h-5 w-5" />}
            title="Nenhum investimento cadastrado"
            description="Cadastre reservas, CDBs, Tesouro, ações e outros. Valores que você já tinha investido podem entrar sem mexer nas contas."
            action={
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => setForm({ open: true })}>
                Cadastrar investimento
              </Button>
            }
          />
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <InvestmentTable items={active} {...actions} />
          {archived.length > 0 && (
            <div className="border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                className="flex w-full items-center gap-1 px-5 py-3 text-xs font-medium text-slate-500 hover:text-slate-700 dark:text-slate-400"
                onClick={() => setShowArchived((v) => !v)}
                aria-expanded={showArchived}
              >
                <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', showArchived && 'rotate-180')} />
                {archived.length} {archived.length === 1 ? 'arquivado' : 'arquivados'}
              </button>
              {showArchived && <InvestmentTable items={archived} {...actions} />}
            </div>
          )}
        </Card>
      )}

      <InvestmentFormModal open={form.open} investment={form.investment} onClose={() => setForm({ open: false })} />
      <InvestmentTxModal target={tx} onClose={() => setTx(null)} />
      <ValuationModal investment={valuing} onClose={() => setValuing(null)} />
    </div>
  )
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }): ReactNode {
  return (
    <div className={cn('flex justify-between gap-3', strong && 'font-semibold')}>
      <dt className={strong ? undefined : 'text-slate-500 dark:text-slate-400'}>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  )
}

interface RowActions {
  onTx: (t: TxTarget) => void
  onValue: (i: InvestmentView) => void
  onEdit: (i: InvestmentView) => void
}

function InvestmentTable({ items, ...actions }: { items: InvestmentView[] } & RowActions): ReactNode {
  if (items.length === 0) return <p className="px-5 py-4 text-sm text-slate-500 dark:text-slate-400">Nenhum investimento ativo.</p>
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-slate-100 text-left text-xs font-medium tracking-wide text-slate-500 uppercase dark:border-slate-800 dark:text-slate-400">
          <th className="py-2.5 pr-3 pl-5">Investimento</th>
          <th className="px-3 py-2.5 text-right">Aplicado</th>
          <th className="px-3 py-2.5 text-right">Valor atual</th>
          <th className="px-3 py-2.5 text-right">Rendimento</th>
          <th className="py-2.5 pr-4 pl-3" />
        </tr>
      </thead>
      <tbody>
        {items.map((i) => (
          <InvestmentRow key={i.id} investment={i} {...actions} />
        ))}
      </tbody>
    </table>
  )
}

function InvestmentRow({ investment: i, onTx, onValue, onEdit }: { investment: InvestmentView } & RowActions): ReactNode {
  const money = useMoney()
  const confirm = useConfirm()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const detail = useData(() => (open ? call('investments:detail', { investmentId: i.id }) : Promise.resolve(null)), [open, i.id])

  const run = async (action: () => Promise<unknown>, success: string): Promise<void> => {
    try {
      await action()
      toast.success(success)
      notifyDataChanged()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const askThen = async (title: string, message: ReactNode, action: () => Promise<unknown>, success: string): Promise<void> => {
    if (await confirm({ title, message, confirmLabel: 'Excluir', danger: true })) await run(action, success)
  }

  return (
    <>
      <tr className="border-t border-slate-100 dark:border-slate-800">
        <td className="py-3 pr-3 pl-5">
          <button type="button" className="flex items-center gap-2 text-left" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            <ChevronDown className={cn('h-4 w-4 shrink-0 text-slate-400 transition-transform', open && 'rotate-180')} />
            <div className="min-w-0">
              <div className="truncate font-medium">{i.name}</div>
              <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                {INVESTMENT_TYPE_LABELS[i.type]}
                {i.institution ? ` · ${i.institution}` : ''}
                {i.lastValuationDate ? ` · valor de ${formatDateBR(i.lastValuationDate)}` : ' · sem valor atualizado'}
              </div>
            </div>
          </button>
        </td>
        <td className="px-3 py-3 text-right text-slate-600 tabular-nums dark:text-slate-300">{money(i.netInvestedCents)}</td>
        <td className="px-3 py-3 text-right font-semibold tabular-nums">{money(i.currentValueCents)}</td>
        <td className={cn('px-3 py-3 text-right tabular-nums', i.profitCents > 0 ? 'text-receita' : i.profitCents < 0 ? 'text-despesa' : 'text-slate-500')}>
          <div className="font-medium">{signedMoney(i.profitCents, money)}</div>
          <div className="text-xs">{percent(i.profitBp)}</div>
        </td>
        <td className="py-3 pr-4 pl-3">
          <div className="flex items-center justify-end gap-0.5">
            {!i.archived && (
              <>
                <IconButton label="Aplicar" onClick={() => onTx({ investment: i, kind: 'aplicacao' })}>
                  <ArrowDownToLine className="h-4 w-4" />
                </IconButton>
                <IconButton label="Resgatar" onClick={() => onTx({ investment: i, kind: 'resgate' })} disabled={i.currentValueCents <= 0}>
                  <ArrowUpFromLine className="h-4 w-4" />
                </IconButton>
                <IconButton label="Atualizar valor atual" onClick={() => onValue(i)}>
                  <RefreshCw className="h-4 w-4" />
                </IconButton>
              </>
            )}
            <IconButton label="Editar" onClick={() => onEdit(i)}>
              <Pencil className="h-4 w-4" />
            </IconButton>
            {i.archived ? (
              <IconButton label="Reativar" onClick={() => void run(() => call('investments:archive', { id: i.id, archived: false }), 'Investimento reativado.')}>
                <ArchiveRestore className="h-4 w-4" />
              </IconButton>
            ) : i.currentValueCents === 0 && i.appliedCents > 0 ? (
              <IconButton label="Arquivar" onClick={() => void run(() => call('investments:archive', { id: i.id, archived: true }), 'Investimento arquivado.')}>
                <Archive className="h-4 w-4" />
              </IconButton>
            ) : (
              <IconButton
                label="Excluir"
                className="hover:text-red-600"
                onClick={() =>
                  void askThen(
                    'Excluir investimento',
                    <>
                      Excluir <strong>{i.name}</strong> com todo o histórico? Esta ação não pode ser desfeita.
                    </>,
                    () => call('investments:delete', { id: i.id }),
                    'Investimento excluído.'
                  )
                }
              >
                <Trash2 className="h-4 w-4" />
              </IconButton>
            )}
          </div>
        </td>
      </tr>
      {open && detail.data && (
        <tr className="bg-slate-50/60 dark:bg-slate-800/20">
          <td colSpan={5} className="px-5 py-3">
            <div className="grid gap-5 md:grid-cols-2">
              <div>
                <div className="mb-1.5 text-xs font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">Aplicações e resgates</div>
                {detail.data.transactions.length === 0 ? (
                  <p className="text-xs text-slate-500">Nenhuma.</p>
                ) : (
                  <ul className="space-y-1">
                    {detail.data.transactions.map((t) => (
                      <li key={t.id} className="flex items-center justify-between gap-2 text-sm">
                        <span className="min-w-0 truncate">
                          {formatDateBR(t.date)} · {t.kind === 'aplicacao' ? 'Aplicação' : 'Resgate'}
                          <span className="text-slate-500"> · {t.accountName ?? 'fora das contas'}</span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1">
                          <span className="font-medium tabular-nums">
                            {t.kind === 'aplicacao' ? '+' : '−'} {money(t.amountCents)}
                          </span>
                          <IconButton
                            label="Excluir movimentação"
                            className="hover:text-red-600"
                            onClick={() =>
                              void askThen(
                                'Excluir movimentação',
                                <>
                                  Excluir {t.kind === 'aplicacao' ? 'esta aplicação' : 'este resgate'}? O investimento
                                  {t.accountName ? ` e a conta ${t.accountName}` : ''} serão recalculados.
                                </>,
                                () => call('investments:deleteTransaction', { id: t.id }),
                                'Movimentação excluída.'
                              )
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </IconButton>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <div className="mb-1.5 text-xs font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">Valores informados</div>
                {detail.data.valuations.length === 0 ? (
                  <p className="text-xs text-slate-500">Nenhum. O valor atual é o líquido aplicado até você informar quanto rendeu.</p>
                ) : (
                  <ul className="space-y-1">
                    {detail.data.valuations.map((v) => (
                      <li key={v.id} className="flex items-center justify-between gap-2 text-sm">
                        <span>{formatDateBR(v.date)}</span>
                        <span className="flex items-center gap-1">
                          <span className="font-medium tabular-nums">{money(v.valueCents)}</span>
                          <IconButton
                            label="Excluir valor"
                            className="hover:text-red-600"
                            onClick={() =>
                              void askThen(
                                'Excluir valor informado',
                                <>Excluir o valor de {formatDateBR(v.date)}?</>,
                                () => call('investments:deleteValuation', { id: v.id }),
                                'Valor excluído.'
                              )
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </IconButton>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  )
}
