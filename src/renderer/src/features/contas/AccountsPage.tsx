import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Archive,
  ArchiveRestore,
  ArrowLeftRight,
  Banknote,
  Building2,
  ChevronDown,
  History,
  Pencil,
  PiggyBank,
  Plus,
  ShoppingBasket,
  SlidersHorizontal,
  Ticket,
  Trash2,
  Wallet
} from 'lucide-react'
import { ACCOUNT_TYPE_LABELS, type AccountGroup } from '@shared/domain'
import type { AccountView, BenefitStatus } from '@shared/schemas/finance'
import { call } from '@renderer/lib/api'
import { cn } from '@renderer/lib/cn'
import { notifyDataChanged, useData } from '@renderer/lib/data'
import { useMoney } from '@renderer/hooks/useMoney'
import { Button, IconButton } from '@renderer/components/ui/Button'
import { Card, CardHeader } from '@renderer/components/ui/Card'
import { Badge, EmptyState, ErrorBox, StatCard } from '@renderer/components/ui/Misc'
import { useConfirm } from '@renderer/components/ui/ConfirmDialog'
import { useToast } from '@renderer/components/ui/Toast'
import { useMovementModal } from '@renderer/features/lancamentos/MovementModal'
import { AccountFormModal } from './AccountFormModal'
import { AdjustBalanceModal } from './AdjustBalanceModal'
import { BenefitCreditModal, type BenefitCreditTarget } from './BenefitCreditModal'

const GROUP_META: Record<AccountGroup, { label: string; color: string }> = {
  banco: { label: 'Bancos', color: '#2563eb' },
  dinheiro: { label: 'Dinheiro físico', color: '#16a34a' },
  beneficio: { label: 'Benefícios', color: '#d97706' }
}

export function AccountsPage(): ReactNode {
  const money = useMoney()
  const navigate = useNavigate()
  const confirm = useConfirm()
  const toast = useToast()
  const openMovement = useMovementModal()

  const { data, error } = useData(
    () => Promise.all([call('accounts:list'), call('accounts:summary'), call('benefits:status'), call('investments:summary')]),
    []
  )
  const [form, setForm] = useState<{ open: boolean; account?: AccountView; type?: AccountView['type'] }>({ open: false })
  const [adjusting, setAdjusting] = useState<AccountView | null>(null)
  const [crediting, setCrediting] = useState<BenefitCreditTarget | null>(null)
  const [showArchived, setShowArchived] = useState(false)

  if (error) return <ErrorBox message={error} />
  if (!data) return null
  const [accounts, summary, benefitStatus, investments] = data

  const active = accounts.filter((a) => !a.archived)
  const conventional = active.filter((a) => a.nature === 'convencional')
  const benefits = active.filter((a) => a.nature === 'beneficio')
  const archived = accounts.filter((a) => a.archived)
  const statusOf = (id: number): BenefitStatus | undefined => benefitStatus.find((b) => b.accountId === id)

  const run = async (action: () => Promise<unknown>, success: string): Promise<void> => {
    try {
      await action()
      toast.success(success)
      notifyDataChanged()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  const remove = async (a: AccountView): Promise<void> => {
    const ok = await confirm({
      title: 'Excluir conta',
      message: (
        <>
          Excluir a conta <strong>{a.name}</strong>? Esta ação não pode ser desfeita.
        </>
      ),
      confirmLabel: 'Excluir',
      danger: true
    })
    if (ok) await run(() => call('accounts:delete', { id: a.id }), 'Conta excluída.')
  }

  const archive = (a: AccountView, archivedFlag: boolean): Promise<void> =>
    run(() => call('accounts:archive', { id: a.id, archived: archivedFlag }), archivedFlag ? 'Conta arquivada.' : 'Conta reativada.')

  const actions = (a: AccountView): ReactNode => (
    <div className="flex items-center justify-end gap-0.5">
      <IconButton label="Ver histórico" onClick={() => navigate(`/lancamentos?conta=${a.id}`)}>
        <History className="h-4 w-4" />
      </IconButton>
      {!a.archived && a.nature === 'convencional' && (
        <IconButton label="Transferir desta conta" onClick={() => openMovement({ mode: 'transferencia', fromAccountId: a.id })}>
          <ArrowLeftRight className="h-4 w-4" />
        </IconButton>
      )}
      {!a.archived && (
        <IconButton label="Ajustar saldo" onClick={() => setAdjusting(a)}>
          <SlidersHorizontal className="h-4 w-4" />
        </IconButton>
      )}
      <IconButton label="Editar" onClick={() => setForm({ open: true, account: a })}>
        <Pencil className="h-4 w-4" />
      </IconButton>
      {a.archived ? (
        <IconButton label="Reativar" onClick={() => void archive(a, false)}>
          <ArchiveRestore className="h-4 w-4" />
        </IconButton>
      ) : a.movementCount > 0 ? (
        <IconButton label="Arquivar" onClick={() => void archive(a, true)}>
          <Archive className="h-4 w-4" />
        </IconButton>
      ) : (
        <IconButton label="Excluir" className="hover:text-red-600" onClick={() => void remove(a)}>
          <Trash2 className="h-4 w-4" />
        </IconButton>
      )}
    </div>
  )

  const accountRow = (a: AccountView): ReactNode => (
    <tr key={a.id} className="group border-t border-slate-100 dark:border-slate-800">
      <td className="py-3 pr-3 pl-5">
        <div className="flex items-center gap-3">
          <span className="h-8 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: a.color }} />
          <div className="min-w-0">
            <div className="truncate font-medium">{a.name}</div>
            {a.institution && <div className="truncate text-xs text-slate-500 dark:text-slate-400">{a.institution}</div>}
          </div>
        </div>
      </td>
      <td className="px-3 py-3 text-sm text-slate-600 dark:text-slate-300">{ACCOUNT_TYPE_LABELS[a.type]}</td>
      <td className={cn('px-3 py-3 text-right font-semibold tabular-nums', a.balanceCents < 0 && 'text-despesa')}>{money(a.balanceCents)}</td>
      <td className="py-3 pr-4 pl-3">{actions(a)}</td>
    </tr>
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500 dark:text-slate-400">Todos os lugares onde você tem dinheiro ou saldo disponível.</p>
        <div className="flex gap-2">
          <Button variant="secondary" icon={<ArrowLeftRight className="h-4 w-4" />} onClick={() => openMovement({ mode: 'transferencia' })}>
            Transferir
          </Button>
          <Button icon={<Plus className="h-4 w-4" />} onClick={() => setForm({ open: true })}>
            Nova conta
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard label="Dinheiro disponível" value={money(summary.availableCents)} tone="info" icon={<Wallet className="h-4 w-4" />} hint="Bancos + dinheiro físico" />
        <StatCard label="Em bancos" value={money(summary.bankCents)} icon={<Building2 className="h-4 w-4" />} />
        <StatCard label="Dinheiro físico" value={money(summary.cashCents)} icon={<Banknote className="h-4 w-4" />} />
        <StatCard label="Benefícios (VA/VR)" value={money(summary.benefitCents)} tone="benefit" icon={<Ticket className="h-4 w-4" />} hint="Separado do dinheiro disponível" />
        <button type="button" className="text-left" onClick={() => navigate('/investimentos')}>
          <StatCard label="Investimentos" value={money(investments.currentValueCents)} icon={<PiggyBank className="h-4 w-4" />} hint="Valor atual, fora do dinheiro disponível" />
        </button>
      </div>

      {active.length > 0 && summary.distribution.some((d) => d.cents > 0) && (
        <Card className="p-5">
          <div className="mb-3 text-sm font-medium">Distribuição dos recursos</div>
          <div className="flex h-3 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            {summary.distribution
              .filter((d) => d.percent > 0)
              .map((d) => (
                <div key={d.group} style={{ width: `${d.percent}%`, backgroundColor: GROUP_META[d.group].color }} title={`${GROUP_META[d.group].label}: ${d.percent}%`} />
              ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {summary.distribution.map((d) => (
              <span key={d.group} className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: GROUP_META[d.group].color }} />
                {GROUP_META[d.group].label}
                <span className="font-medium tabular-nums">{d.percent.toLocaleString('pt-BR')}%</span>
              </span>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <CardHeader title="Dinheiro convencional" description="Contas bancárias, contas digitais e dinheiro em espécie." />
        {conventional.length === 0 ? (
          <EmptyState
            icon={<Building2 className="h-5 w-5" />}
            title="Nenhuma conta cadastrada"
            description="Cadastre seus bancos, contas digitais e o dinheiro da carteira."
            action={
              <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setForm({ open: true })}>
                Cadastrar conta
              </Button>
            }
          />
        ) : (
          <table className="w-full">
            <thead>
              <tr className="text-left text-xs font-medium tracking-wide text-slate-500 uppercase dark:text-slate-400">
                <th className="py-2 pr-3 pl-5">Conta</th>
                <th className="px-3 py-2">Tipo</th>
                <th className="px-3 py-2 text-right">Saldo</th>
                <th className="py-2 pr-4 pl-3" />
              </tr>
            </thead>
            <tbody>{conventional.map(accountRow)}</tbody>
          </table>
        )}
      </Card>

      <Card>
        <CardHeader
          title="Vale-alimentação e vale-refeição"
          description="Benefícios ficam separados do dinheiro convencional e não podem ser transferidos."
          action={
            <Button variant="secondary" size="sm" icon={<Plus className="h-4 w-4" />} onClick={() => setForm({ open: true, type: 'vale_alimentacao' })}>
              Novo benefício
            </Button>
          }
        />
        {benefits.length === 0 ? (
          <EmptyState icon={<Ticket className="h-5 w-5" />} title="Nenhum benefício cadastrado" description="Cadastre seu VA, VR ou outros benefícios." />
        ) : (
          <div className="grid gap-4 p-5 md:grid-cols-2 xl:grid-cols-3">
            {benefits.map((a) => {
              const st = statusOf(a.id)
              return (
                <div key={a.id} className="rounded-xl border border-slate-200 p-4 dark:border-slate-700">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-9 w-9 items-center justify-center rounded-lg text-white" style={{ backgroundColor: a.color }}>
                        <Ticket className="h-4 w-4" />
                      </span>
                      <div>
                        <div className="font-medium">{a.name}</div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{ACCOUNT_TYPE_LABELS[a.type]}</div>
                      </div>
                    </div>
                    {actions(a)}
                  </div>
                  <div className="mt-3 text-2xl font-semibold text-beneficio tabular-nums">{money(a.balanceCents)}</div>
                  <div className="mt-1 space-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {a.monthlyCreditCents ? (
                      <div>
                        Crédito mensal: {money(a.monthlyCreditCents)}
                        {a.creditDay ? ` · dia ${a.creditDay}` : ''}
                      </div>
                    ) : null}
                    {st && <div>Consumo no mês: {money(st.monthConsumptionCents)}</div>}
                  </div>
                  {st?.creditDue && (
                    <div className="mt-2">
                      <Badge tone="amber">Crédito deste mês ainda não registrado</Badge>
                    </div>
                  )}
                  <div className="mt-3 flex gap-2">
                    <Button size="sm" icon={<ShoppingBasket className="h-4 w-4" />} onClick={() => openMovement({ mode: 'despesa', accountId: a.id })}>
                      Registrar compra
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setCrediting({ account: a })}>
                      Registrar crédito
                    </Button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Card>

      {archived.length > 0 && (
        <Card>
          <button
            type="button"
            onClick={() => setShowArchived((v) => !v)}
            className="flex w-full items-center justify-between px-5 py-4 text-left text-sm font-medium"
          >
            Contas arquivadas ({archived.length})
            <ChevronDown className={cn('h-4 w-4 transition-transform', showArchived && 'rotate-180')} />
          </button>
          {showArchived && (
            <table className="w-full">
              <tbody>{archived.map(accountRow)}</tbody>
            </table>
          )}
        </Card>
      )}

      {active.length > 0 && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Saldos calculados a partir do saldo inicial de cada conta e de todas as movimentações efetivadas. Lançamentos pendentes não alteram saldos.
        </p>
      )}

      <AccountFormModal open={form.open} account={form.account} initialType={form.type} onClose={() => setForm({ open: false })} />
      <AdjustBalanceModal account={adjusting} onClose={() => setAdjusting(null)} />
      <BenefitCreditModal target={crediting} onClose={() => setCrediting(null)} />
    </div>
  )
}
