import { useMemo, useState, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, ChevronLeft, Info, Loader2, Upload } from 'lucide-react'
import { BANK_ROUNDING_CENTS } from '@shared/cards'
import { addMonths, formatDateBR, formatMonthLabel } from '@shared/date'
import type { CategoryView } from '@shared/schemas/finance'
import type { RowStatus, RowType, StatementAnalysis, StatementRow } from '@shared/schemas/statement'
import { call } from '@renderer/lib/api'
import { cn } from '@renderer/lib/cn'
import { useData } from '@renderer/lib/data'
import { useMoney } from '@renderer/hooks/useMoney'
import { Button } from '@renderer/components/ui/Button'
import { useConfirm } from '@renderer/components/ui/ConfirmDialog'
import { Checkbox, MoneyInput, Select } from '@renderer/components/ui/Form'
import { Badge, ErrorBox } from '@renderer/components/ui/Misc'
import { Modal } from '@renderer/components/ui/Modal'
import { applyChoice, initialChoices, isComplete, needsCategory, toImport, TYPE_LABELS, type Choice } from './choices'

/** Linhas desenhadas de cada vez; o resto aparece com "Mostrar mais". */
const PAGE = 150

const lines = (n: number): string => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'linha' : 'linhas'}`

interface Option {
  id: number
  label: string
}
interface Lists {
  categories: CategoryView[]
  accounts: Option[]
  investments: Option[]
  invoices: Array<Option & { remainingCents: number }>
  targetName: string
}

async function loadLists(analysis: StatementAnalysis): Promise<Lists> {
  const [categories, accounts, investments, cards] = await Promise.all([
    call('categories:list'),
    call('accounts:list'),
    call('investments:list'),
    call('cards:list')
  ])
  const isAccount = analysis.target === 'conta'
  const invoices = isAccount
    ? await Promise.all(
        cards
          .filter((c) => !c.archived)
          .map(async (c) =>
            (await call('cards:invoices', { cardId: c.id }))
              .filter((i) => i.remainingCents > 0)
              .map((i) => ({ id: i.id, label: `${i.referenceMonth.slice(5)}/${i.referenceMonth.slice(0, 4)} · ${c.name}`, remainingCents: i.remainingCents }))
          )
      )
    : []
  return {
    categories,
    accounts: accounts
      .filter((a) => !a.archived && a.nature === 'convencional' && a.id !== analysis.accountId)
      .map((a) => ({ id: a.id, label: a.name })),
    investments: investments.filter((i) => !i.archived).map((i) => ({ id: i.id, label: i.name })),
    invoices: invoices.flat(),
    targetName: (isAccount ? accounts.find((a) => a.id === analysis.accountId) : cards.find((c) => c.id === analysis.cardId))?.name ?? ''
  }
}

interface Props {
  analysis: StatementAnalysis
  onClose: () => void
  onBack: () => void
  onMonth: (month: string) => Promise<void>
  onDone: (created: number) => void
}

/** Prévia da importação: nada é gravado até o usuário confirmar. */
export function StatementPreview({ analysis, onClose, onBack, onMonth, onDone }: Props): ReactNode {
  const money = useMoney()
  const confirm = useConfirm()
  const lists = useData(() => loadLists(analysis), [analysis])
  const [choices, setChoices] = useState(() => initialChoices(analysis.rows))
  const [typedTotal, setTypedTotal] = useState(0)
  const [accept, setAccept] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const isCard = analysis.target === 'cartao'
  const { fresh, repeated, blocked, ignored } = useMemo(() => {
    const of = (...status: RowStatus[]): StatementRow[] => analysis.rows.filter((r) => status.includes(r.status))
    const start = initialChoices(analysis.rows)
    const missing = (r: StatementRow): number => Number(isComplete(start.get(r.id)!))
    return {
      // A ordem é a da abertura: as linhas não pulam de lugar enquanto o usuário escolhe.
      fresh: of('novo').sort((a, b) => missing(a) - missing(b)),
      repeated: of('possivel_repetido'),
      blocked: of('bloqueado'),
      ignored: of('ja_importado', 'parcela_existente', 'ignorado')
    }
  }, [analysis])

  const included = analysis.rows.filter((r) => choices.get(r.id)?.include)
  const incomplete = included.filter((r) => !isComplete(choices.get(r.id)!)).length
  const typedOk = isCard && typedTotal > 0 && Math.abs(typedTotal - analysis.linesCents) <= BANK_ROUNDING_CENTS
  const checked = analysis.check.status === 'confere' || typedOk
  const allowed = included.length > 0 && incomplete === 0 && (checked || accept) && !!lists.data && !busy

  const change = (id: string, c: Partial<Choice>): void => setChoices((prev) => applyChoice(analysis.rows, prev, id, c))
  const setAll = (rows: StatementRow[], include: boolean): void =>
    setChoices((prev) => {
      const next = new Map(prev)
      for (const r of rows) next.set(r.id, { ...prev.get(r.id)!, include })
      return next
    })

  const leave = async (go: () => void | Promise<void>): Promise<void> => {
    if (busy) return
    const touched = [...choices.values()].some((c) => c.touched)
    if (
      touched &&
      !(await confirm({
        title: 'Descartar as escolhas?',
        message: 'As categorias e os tipos que você escolheu nesta prévia serão perdidos. Nada foi importado.',
        confirmLabel: 'Descartar',
        danger: true
      }))
    )
      return
    setBusy(true)
    setFailure(null)
    try {
      await go()
    } catch (e) {
      setFailure((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const runImport = async (): Promise<void> => {
    setBusy(true)
    setFailure(null)
    try {
      onDone((await call('statements:import', toImport(analysis, choices, typedOk ? typedTotal : null, accept))).created)
    } catch (e) {
      setFailure((e as Error).message)
      setBusy(false)
    }
  }

  const table = (rows: StatementRow[]): ReactNode => (
    <RowsTable rows={rows} choices={choices} lists={lists.data!} isCard={isCard} onChange={change} />
  )

  return (
    <Modal
      open
      title="Prévia da importação"
      width="max-w-6xl"
      onClose={() => void leave(onClose)}
      footer={
        <>
          <Button variant="ghost" className="mr-auto" disabled={busy} icon={<ChevronLeft className="h-4 w-4" />} onClick={() => void leave(onBack)}>
            Voltar
          </Button>
          <span className="self-center text-sm text-slate-500 dark:text-slate-400" role="status">
            {incomplete > 0
              ? `Falta escolher em ${lines(incomplete)}`
              : included.length > 0 && !checked && !accept
                ? 'Falta confirmar a conferência'
                : ''}
          </span>
          <Button variant="secondary" disabled={busy} onClick={() => void leave(onClose)}>
            Cancelar
          </Button>
          <Button
            disabled={!allowed}
            icon={busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            onClick={() => void runImport()}
          >
            {included.length > 0 ? `Importar ${lines(included.length)}` : 'Importar'}
          </Button>
        </>
      }
    >
      <div className="space-y-5 text-sm">
        {failure && (
          <div className="sticky top-0 z-10 rounded-lg bg-white dark:bg-slate-900">
            <ErrorBox message={failure} />
          </div>
        )}
        <div data-autofocus tabIndex={-1} className="flex flex-wrap items-start gap-x-8 gap-y-3 outline-none">
          <Fact label="Arquivo" value={analysis.fileName} hint={analysis.label} />
          <Fact label={isCard ? 'Cartão' : 'Conta'} value={lists.data?.targetName ?? '…'} />
          <Fact label="Período" value={`${formatDateBR(analysis.periodStart)} a ${formatDateBR(analysis.periodEnd)}`} />
          <Fact label={isCard ? 'Total lido' : 'Entradas menos saídas'} value={money(analysis.linesCents)} />
          {isCard && analysis.invoiceMonth && (
            <label className="flex flex-col">
              <span className="text-xs text-slate-500 dark:text-slate-400">Vencimento da fatura</span>
              <Select
                className="mt-0.5 h-9 w-48"
                disabled={busy}
                value={analysis.invoiceMonth}
                onChange={(e) => {
                  const month = e.target.value
                  void leave(() => onMonth(month))
                }}
              >
                {[-2, -1, 0, 1, 2].map((d) => (
                  <option key={d} value={addMonths(analysis.invoiceMonth!, d)}>
                    {formatMonthLabel(addMonths(analysis.invoiceMonth!, d))}
                  </option>
                ))}
              </Select>
            </label>
          )}
        </div>

        <div className="space-y-2">
          {analysis.invoiceMonthGuessed && (
            <Notice tone="info">
              O arquivo não diz o mês da fatura. Pelo dia do fechamento, é a de <strong>{formatMonthLabel(analysis.invoiceMonth!).toLowerCase()}</strong>.
              Se não for, troque acima.
            </Notice>
          )}
          {analysis.invoiceOpen && (
            <Notice tone="warn">Esta fatura ainda não fechou. Importe de novo depois do fechamento: só as linhas novas vão entrar.</Notice>
          )}
          <CheckNotice analysis={analysis} typedOk={typedOk} />
          {!checked && (
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg border border-slate-200 px-4 py-3 dark:border-slate-800">
              {isCard && (
                <label className="flex items-center gap-2">
                  Total da fatura no app do banco
                  <span className="w-40">
                    <MoneyInput value={typedTotal} onChange={setTypedTotal} />
                  </span>
                </label>
              )}
              {isCard && typedTotal > 0 && (
                <span className="text-despesa">Diferença de {money(Math.abs(typedTotal - analysis.linesCents))}</span>
              )}
              <Checkbox checked={accept} onChange={setAccept} label="Importar mesmo sem a conferência bater" />
            </div>
          )}
          <BalanceNotice analysis={analysis} included={included} />
          {analysis.missing.length > 0 && (
            <Notice tone="warn">
              {analysis.missing.length === 1 ? 'Uma linha importada antes não está' : `${analysis.missing.length} linhas importadas antes não estão`} mais
              nesta fatura. O app não apaga sozinho; confira e exclua se for o caso:
              <ul className="mt-1 list-disc pl-5">
                {analysis.missing.slice(0, 20).map((m, i) => (
                  <li key={i}>
                    {formatDateBR(m.date)} · {m.description} · {money(Math.abs(m.amountCents))}
                  </li>
                ))}
              </ul>
              {analysis.missing.length > 20 && <p>… e mais {analysis.missing.length - 20}.</p>}
            </Notice>
          )}
        </div>

        {lists.error && <ErrorBox message={lists.error} />}
        {!lists.data ? (
          !lists.error && (
            <p className="flex items-center gap-2 py-8 text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Carregando…
            </p>
          )
        ) : (
          <>
            {fresh.length === 0 && repeated.length === 0 && <Notice tone="info">Nada novo para importar: tudo o que está no arquivo já está no app ou não entra.</Notice>}
            {fresh.length > 0 && (
              <Section title={`Para importar (${fresh.length})`} description="Trocar a categoria de uma loja vale para as outras linhas dela.">
                {table(fresh)}
              </Section>
            )}
            {repeated.length > 0 && (
              <Section
                title={`Possíveis repetidos (${repeated.length})`}
                description="Ficam de fora, a menos que você marque."
                action={
                  <Button size="sm" variant="ghost" onClick={() => setAll(repeated, !repeated.every((r) => choices.get(r.id)!.include))}>
                    {repeated.every((r) => choices.get(r.id)!.include) ? 'Desmarcar todos' : 'Marcar todos'}
                  </Button>
                }
              >
                {table(repeated)}
              </Section>
            )}
            {blocked.length > 0 && (
              <Section title={`Não podem entrar (${blocked.length})`} description="Veja o motivo de cada uma.">
                <SkippedList rows={blocked} />
              </Section>
            )}
            {ignored.length > 0 && (
              <details>
                <summary className="cursor-pointer font-semibold">Já importadas ou ignoradas ({ignored.length})</summary>
                <div className="mt-2">
                  <SkippedList rows={ignored} />
                </div>
              </details>
            )}
          </>
        )}
      </div>
    </Modal>
  )
}

/* ------------------------------------------------------------------ Avisos */

function CheckNotice({ analysis, typedOk }: { analysis: StatementAnalysis; typedOk: boolean }): ReactNode {
  const money = useMoney()
  const { check, target } = analysis
  if (check.status === 'confere') {
    return (
      <Notice tone="ok">
        {target === 'cartao'
          ? `Conferência certa: a soma bate com o total do banco${check.roundingCents ? ` (${money(check.roundingCents)} de arredondamento do banco)` : ''}.`
          : 'Conferência certa: os lançamentos batem com os saldos do banco.'}
      </Notice>
    )
  }
  if (typedOk) return <Notice tone="ok">Conferência certa: a soma bate com o total que você digitou.</Notice>
  if (check.status === 'sem_total') {
    return (
      <Notice tone="warn">
        {target === 'cartao'
          ? 'O arquivo não traz o total da fatura. Digite o total que aparece no app do banco para conferir.'
          : 'O extrato não traz saldos suficientes para conferir a soma. Confira os valores antes de importar.'}
      </Notice>
    )
  }
  return (
    <Notice tone="warn">
      A soma não bate: o banco informa <strong>{money(check.expectedCents)}</strong> e o app leu <strong>{money(check.readCents)}</strong> (diferença de{' '}
      {money(Math.abs(check.expectedCents - check.readCents))}). {target === 'cartao' && 'Se o total no app do banco for outro, digite abaixo.'}
    </Notice>
  )
}

/** Saldo do app depois da importação, comparado com o do banco. É aviso, não bloqueio. */
function BalanceNotice({ analysis, included }: { analysis: StatementAnalysis; included: StatementRow[] }): ReactNode {
  const money = useMoney()
  const closing = analysis.closingBalance
  if (!closing) return null
  const after = closing.appCents + included.reduce((sum, r) => (r.date <= closing.date ? sum + r.amountCents : sum), 0)
  const difference = closing.bankCents - after
  return difference === 0 ? (
    <Notice tone="ok">
      Depois de importar, o saldo do app em {formatDateBR(closing.date)} fica igual ao do banco: <strong>{money(after)}</strong>.
    </Notice>
  ) : (
    <Notice tone="info">
      Em {formatDateBR(closing.date)}, o banco tem <strong>{money(closing.bankCents)}</strong> e o app vai ficar com <strong>{money(after)}</strong> (diferença
      de {money(Math.abs(difference))}). Pode ser uma linha de fora, um lançamento que falta ou o saldo inicial da conta.
    </Notice>
  )
}

function Notice({ tone, children }: { tone: 'ok' | 'warn' | 'info'; children: ReactNode }): ReactNode {
  const styles = {
    ok: 'bg-green-50 text-green-800 dark:bg-green-500/10 dark:text-green-300',
    warn: 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300',
    info: 'bg-blue-50 text-blue-800 dark:bg-blue-500/10 dark:text-blue-300'
  }[tone]
  const Icon = { ok: CheckCircle2, warn: AlertTriangle, info: Info }[tone]
  return (
    <div role="status" className={cn('flex items-start gap-2 rounded-lg px-4 py-3', styles)}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0">{children}</div>
    </div>
  )
}

function Fact({ label, value, hint }: { label: string; value: string; hint?: string }): ReactNode {
  return (
    <div className="min-w-0">
      <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
      <div className="mt-0.5 max-w-72 truncate font-medium tabular-nums" title={value}>
        {value}
      </div>
      {hint && <div className="text-xs text-slate-500 dark:text-slate-400">{hint}</div>}
    </div>
  )
}

function Section({ title, description, action, children }: { title: string; description: string; action?: ReactNode; children: ReactNode }): ReactNode {
  return (
    <section>
      <div className="mb-2 flex items-end justify-between gap-3">
        <div>
          <h3 className="font-semibold">{title}</h3>
          <p className="text-slate-500 dark:text-slate-400">{description}</p>
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

/* ------------------------------------------------------------------ Linhas */

function useMore<T>(rows: T[]): { shown: T[]; more: ReactNode } {
  const [limit, setLimit] = useState(PAGE)
  const rest = rows.length - limit
  return {
    shown: rows.slice(0, limit),
    more: rest > 0 && (
      <div className="border-t border-slate-100 p-2 text-center dark:border-slate-800">
        <Button size="sm" variant="ghost" onClick={() => setLimit(limit + PAGE)}>
          Mostrar mais (faltam {rest.toLocaleString('pt-BR')})
        </Button>
      </div>
    )
  }
}

function RowsTable({
  rows,
  choices,
  lists,
  isCard,
  onChange
}: {
  rows: StatementRow[]
  choices: Map<string, Choice>
  lists: Lists
  isCard: boolean
  onChange: (id: string, c: Partial<Choice>) => void
}): ReactNode {
  const { shown, more } = useMore(rows)
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
      <table className="w-full min-w-[52rem] table-fixed text-left">
        <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
          <tr>
            <th className="w-10 px-3 py-2">
              <span className="sr-only">Importar</span>
            </th>
            <th className="w-26 px-2 py-2 font-medium">Data</th>
            <th className="px-2 py-2 font-medium">Descrição</th>
            <th className="w-32 px-2 py-2 text-right font-medium">Valor</th>
            <th className={cn('px-2 py-2 font-medium', isCard ? 'w-32' : 'w-50')}>Tipo</th>
            <th className="w-60 px-2 py-2 font-medium">{isCard ? 'Categoria' : 'Categoria ou destino'}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
          {shown.map((r) => (
            <PreviewRow key={r.id} row={r} choice={choices.get(r.id)!} lists={lists} onChange={onChange} />
          ))}
        </tbody>
      </table>
      {more}
    </div>
  )
}

function PreviewRow({
  row,
  choice,
  lists,
  onChange
}: {
  row: StatementRow
  choice: Choice
  lists: Lists
  onChange: (id: string, c: Partial<Choice>) => void
}): ReactNode {
  return (
    <tr className={cn('align-top', !choice.include && 'text-slate-400 dark:text-slate-500')}>
      <td className="px-3 py-3">
        <input
          type="checkbox"
          aria-label={`Importar ${row.description}`}
          checked={choice.include}
          onChange={(e) => onChange(row.id, { include: e.target.checked })}
          className="h-4 w-4 rounded border-slate-300 accent-blue-600"
        />
      </td>
      <td className="px-2 py-3 whitespace-nowrap tabular-nums">{formatDateBR(row.date)}</td>
      <td className="px-2 py-3">
        <Description row={row} />
      </td>
      <td className="px-2 py-3 text-right">
        <Amount cents={row.amountCents} />
      </td>
      <td className="px-2 py-2">
        {row.types.length > 1 ? (
          <Select
            className="h-9"
            aria-label={`Tipo de ${row.description}`}
            disabled={!choice.include}
            value={choice.type ?? ''}
            onChange={(e) => onChange(row.id, { type: e.target.value as RowType })}
          >
            {choice.type === null && <option value="">Escolher tipo</option>}
            {row.types.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABELS[t]}
              </option>
            ))}
          </Select>
        ) : (
          <span className="inline-block py-1.5">{choice.type && TYPE_LABELS[choice.type]}</span>
        )}
      </td>
      <td className="px-2 py-2">
        <Destination row={row} choice={choice} lists={lists} onChange={onChange} />
      </td>
    </tr>
  )
}

function Destination({
  row,
  choice,
  lists,
  onChange
}: {
  row: StatementRow
  choice: Choice
  lists: Lists
  onChange: (id: string, c: Partial<Choice>) => void
}): ReactNode {
  const money = useMoney()
  const pick = (label: string, value: number | null, options: Option[], empty: string, apply: (id: number | null) => Partial<Choice>): ReactNode => (
    <>
      <Select
        className={cn('h-9', choice.include && value === null && 'ring-2 ring-amber-500/70')}
        aria-label={`${label} de ${row.description}`}
        disabled={!choice.include || options.length === 0}
        value={value ?? ''}
        onChange={(e) => onChange(row.id, apply(e.target.value ? Number(e.target.value) : null))}
      >
        <option value="">Escolher {label.toLowerCase()}</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </Select>
      {options.length === 0 && <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{empty}</p>}
    </>
  )

  if (needsCategory(choice.type)) {
    const kind = choice.type === 'receita' ? 'receita' : 'despesa'
    const options = lists.categories.filter((c) => c.kind === kind).map((c) => ({ id: c.id, label: c.name }))
    return (
      <>
        {pick('Categoria', choice.categoryId, options, 'Cadastre uma categoria primeiro.', (categoryId) => ({ categoryId }))}
        {row.suggestion?.review && !choice.touched && choice.include && (
          <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">Loja que vende de tudo: confira.</p>
        )}
      </>
    )
  }
  if (choice.type === 'transferencia')
    return pick('Outra conta', choice.otherAccountId, lists.accounts, 'Cadastre a outra conta em Contas.', (otherAccountId) => ({ otherAccountId }))
  if (choice.type === 'investimento')
    return pick('Investimento', choice.investmentId, lists.investments, 'Cadastre em Investimentos primeiro.', (investmentId) => ({ investmentId }))
  if (choice.type === 'pagamento_fatura') {
    const options = lists.invoices.map((i) => ({ id: i.id, label: `${i.label} · falta ${money(i.remainingCents)}` }))
    return pick('Fatura', choice.invoiceId, options, 'Não há fatura em aberto.', (invoiceId) => ({ invoiceId }))
  }
  return <span className="inline-block py-1.5 text-slate-500 dark:text-slate-400">Não precisa</span>
}

function Description({ row }: { row: StatementRow }): ReactNode {
  return (
    <>
      <div className="flex items-center gap-2">
        <span className="truncate font-medium" title={row.bankText}>
          {row.description}
        </span>
        {row.installment && (
          <Badge tone="violet">
            {row.installment.number}/{row.installment.count}
          </Badge>
        )}
      </div>
      {!row.installment && row.bankText.trim() !== row.description && (
        <div className="truncate text-xs text-slate-500 dark:text-slate-400" title={row.bankText}>
          {row.bankText}
        </div>
      )}
      {row.message && <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{row.message}</div>}
    </>
  )
}

function Amount({ cents }: { cents: number }): ReactNode {
  const money = useMoney()
  return (
    <span className={cn('font-semibold whitespace-nowrap tabular-nums', cents < 0 ? 'text-despesa' : 'text-receita')}>
      {cents < 0 ? '−' : '+'} {money(Math.abs(cents))}
    </span>
  )
}

/** Linhas que não entram, com o motivo. */
function SkippedList({ rows }: { rows: StatementRow[] }): ReactNode {
  const { shown, more } = useMore(rows)
  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800">
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {shown.map((r) => (
          <li key={r.id} className="flex items-start gap-4 px-3 py-2.5">
            <span className="w-22 shrink-0 tabular-nums">{formatDateBR(r.date)}</span>
            <div className="min-w-0 flex-1">
              <Description row={r} />
            </div>
            <Amount cents={r.amountCents} />
          </li>
        ))}
      </ul>
      {more}
    </div>
  )
}
