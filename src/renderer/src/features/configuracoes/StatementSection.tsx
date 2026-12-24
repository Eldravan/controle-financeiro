import { useState, type ReactNode } from 'react'
import { Trash2, Undo2 } from 'lucide-react'
import { formatMonthLabel } from '@shared/date'
import type { CategoryRuleView, ImportBatchView } from '@shared/schemas/statement'
import { call } from '@renderer/lib/api'
import { CategoryIcon } from '@renderer/lib/categoryIcons'
import { notifyDataChanged, useData } from '@renderer/lib/data'
import { Button, IconButton } from '@renderer/components/ui/Button'
import { Card, CardHeader } from '@renderer/components/ui/Card'
import { useConfirm } from '@renderer/components/ui/ConfirmDialog'
import { SettingRow } from '@renderer/components/ui/Controls'
import { Select, TextInput } from '@renderer/components/ui/Form'
import { Badge, ErrorBox } from '@renderer/components/ui/Misc'
import { useToast } from '@renderer/components/ui/Toast'
import { ImportStatementButton } from '@renderer/features/importar/ImportStatement'

const FEW = 5

/** O SQLite grava o horário em UTC; aqui aparece no horário do computador. */
const localTime = (utc: string): string =>
  new Date(`${utc.replace(' ', 'T')}Z`).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })

/** Seção "Extrato e fatura do banco" de Configurações: importar, desfazer e categorias aprendidas. */
export function StatementSection(): ReactNode {
  const toast = useToast()
  const batches = useData(() => call('statements:batches'), [])
  const rules = useData(() => Promise.all([call('categoryRules:list'), call('categories:list')]), [])

  const run = async (action: () => Promise<unknown>, success: string): Promise<void> => {
    try {
      await action()
      toast.success(success)
      notifyDataChanged()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  return (
    <>
      <Card>
        <CardHeader title="Extrato e fatura do banco" description="Lê o arquivo que você baixou do banco, aqui no computador, sem internet." />
        <SettingRow
          title="Importar"
          description="Nubank: fatura do cartão em OFX ou CSV. Itaú: extrato da conta em PDF. Você confere tudo antes de gravar."
        >
          <ImportStatementButton variant="primary" />
        </SettingRow>
        {batches.error && (
          <div className="px-5 pb-4">
            <ErrorBox message={batches.error} />
          </div>
        )}
        {batches.data && batches.data.length > 0 && <Batches list={batches.data} run={run} />}
      </Card>

      <Card>
        <CardHeader
          title="Categorias aprendidas"
          description="Quando você troca a categoria de uma loja na importação, o app lembra na próxima. Mudar aqui não altera o que já foi lançado."
        />
        {rules.error && (
          <div className="p-4">
            <ErrorBox message={rules.error} />
          </div>
        )}
        {rules.data && <Rules rules={rules.data[0]} categories={rules.data[1]} run={run} />}
      </Card>
    </>
  )
}

type Run = (action: () => Promise<unknown>, success: string) => Promise<void>

function Batches({ list, run }: { list: ImportBatchView[]; run: Run }): ReactNode {
  const confirm = useConfirm()
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState(false)

  const undo = async (b: ImportBatchView): Promise<void> => {
    const ok = await confirm({
      title: 'Desfazer importação',
      message: (
        <>
          Tudo o que entrou por <strong>{b.fileName}</strong> em {b.targetName} será apagado, até o que você editou depois. Lançamentos pendentes que foram
          baixados voltam a ficar pendentes. As categorias aprendidas continuam.
        </>
      ),
      confirmLabel: 'Desfazer importação',
      danger: true
    })
    if (!ok) return
    setBusy(true)
    await run(() => call('statements:undo', { id: b.id }), 'Importação desfeita.')
    setBusy(false)
  }

  return (
    <div className="border-t border-slate-100 dark:border-slate-800">
      <h3 className="px-5 pt-4 pb-1 text-sm font-medium">Importações feitas</h3>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {(all ? list : list.slice(0, FEW)).map((b) => (
          <li key={b.id} className="flex items-center justify-between gap-4 px-5 py-3 text-sm">
            <div className="min-w-0">
              <div className="truncate font-medium" title={b.fileName}>
                {b.targetName}
                {b.invoiceMonth && ` · fatura de ${formatMonthLabel(b.invoiceMonth).toLowerCase()}`}
              </div>
              <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                {localTime(b.createdAt)} · {b.itemCount.toLocaleString('pt-BR')} {b.itemCount === 1 ? 'linha' : 'linhas'} · {b.fileName}
              </div>
            </div>
            <Button size="sm" variant="secondary" disabled={busy} icon={<Undo2 className="h-4 w-4" />} onClick={() => void undo(b)}>
              Desfazer
            </Button>
          </li>
        ))}
      </ul>
      {list.length > FEW && (
        <div className="px-5 pb-3">
          <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>
            {all ? 'Mostrar menos' : `Mostrar todas (${list.length})`}
          </Button>
        </div>
      )}
    </div>
  )
}

function Rules({
  rules,
  categories,
  run
}: {
  rules: CategoryRuleView[]
  categories: Array<{ id: number; name: string; kind: string }>
  run: Run
}): ReactNode {
  const [search, setSearch] = useState('')
  if (rules.length === 0) {
    return <p className="px-5 py-4 text-sm text-slate-500 dark:text-slate-400">Nada aprendido ainda.</p>
  }
  const term = search.trim().toLocaleLowerCase('pt-BR')
  const shown = rules.filter((r) => `${r.label} ${r.categoryName}`.toLocaleLowerCase('pt-BR').includes(term))
  return (
    <>
      {rules.length > 8 && (
        <div className="px-5 pt-4">
          <TextInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Pesquisar loja ou categoria…" aria-label="Pesquisar" />
        </div>
      )}
      <ul className="max-h-96 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
        {shown.map((r) => (
          <li key={r.id} className="flex items-center gap-3 px-5 py-2.5 text-sm">
            <CategoryIcon icon={r.categoryIcon} color={r.categoryColor} size="sm" />
            <span className="min-w-0 flex-1 truncate font-medium" title={r.label}>
              {r.label}
            </span>
            {r.kind === 'receita' && <Badge tone="green">Receita</Badge>}
            <Select
              className="h-9 w-52"
              aria-label={`Categoria de ${r.label}`}
              value={r.categoryId}
              onChange={(e) => {
                const categoryId = Number(e.target.value)
                void run(() => call('categoryRules:update', { id: r.id, categoryId }), 'Categoria trocada.')
              }}
            >
              {categories
                .filter((c) => c.kind === r.kind)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </Select>
            <IconButton
              label={`Esquecer ${r.label}`}
              className="hover:text-red-600"
              onClick={() => void run(() => call('categoryRules:delete', { id: r.id }), 'O app esqueceu essa loja.')}
            >
              <Trash2 className="h-4 w-4" />
            </IconButton>
          </li>
        ))}
        {shown.length === 0 && <li className="px-5 py-4 text-sm text-slate-500 dark:text-slate-400">Nenhuma loja encontrada.</li>}
      </ul>
    </>
  )
}
