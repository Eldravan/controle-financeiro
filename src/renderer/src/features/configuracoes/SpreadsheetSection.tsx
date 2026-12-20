import { useMemo, useState, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Download, FileSpreadsheet, FileUp, Info, Loader2, Upload, XCircle } from 'lucide-react'
import type { SpreadsheetAnalysis } from '@shared/schemas/spreadsheet'
import { call } from '@renderer/lib/api'
import { notifyDataChanged } from '@renderer/lib/data'
import { cn } from '@renderer/lib/cn'
import { Button } from '@renderer/components/ui/Button'
import { Card, CardHeader } from '@renderer/components/ui/Card'
import { SettingRow } from '@renderer/components/ui/Controls'
import { Checkbox } from '@renderer/components/ui/Form'
import { Badge } from '@renderer/components/ui/Misc'
import { Modal } from '@renderer/components/ui/Modal'
import { useToast } from '@renderer/components/ui/Toast'

type Busy = 'template' | 'export' | 'analyze' | null

/** Limite de linhas desenhadas nas listas da prévia (o resto é resumido). */
const MAX_LISTED = 300

const plural = (n: number, one: string, many: string): string => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`

/** Seção "Planilha Excel" de Configurações: baixar modelo, importar e exportar. */
export function SpreadsheetSection(): ReactNode {
  const toast = useToast()
  const [busy, setBusy] = useState<Busy>(null)
  const [analysis, setAnalysis] = useState<SpreadsheetAnalysis | null>(null)

  const save = async (kind: 'template' | 'export'): Promise<void> => {
    setBusy(kind)
    try {
      const r = await call(kind === 'template' ? 'spreadsheet:template' : 'spreadsheet:export')
      if (r.saved) toast.success(kind === 'template' ? `Modelo salvo: ${r.fileName}` : `Planilha exportada: ${r.fileName}`)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const analyze = async (): Promise<void> => {
    setBusy('analyze')
    try {
      const result = await call('spreadsheet:analyze')
      if (result) setAnalysis(result)
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const spinner = <Loader2 className="h-4 w-4 animate-spin" />

  return (
    <Card>
      <CardHeader
        title="Planilha Excel"
        description="Preencha seus dados no Excel e traga para o app, ou leve tudo do app para uma planilha. Os arquivos ficam só no seu computador."
      />
      <div className="divide-y divide-slate-100 dark:divide-slate-800">
        <SettingRow title="Baixar modelo" description="Planilha vazia, com instruções, listas prontas e um exemplo em cada aba.">
          <Button variant="secondary" icon={busy === 'template' ? spinner : <Download className="h-4 w-4" />} disabled={busy !== null} onClick={() => void save('template')}>
            Baixar modelo
          </Button>
        </SettingRow>
        <SettingRow
          title="Importar planilha"
          description="Você vê uma prévia antes: nada é gravado até confirmar. Lançamentos que já existem não são duplicados."
        >
          <Button icon={busy === 'analyze' ? spinner : <Upload className="h-4 w-4" />} disabled={busy !== null} onClick={() => void analyze()}>
            {busy === 'analyze' ? 'Analisando…' : 'Importar planilha'}
          </Button>
        </SettingRow>
        <SettingRow title="Exportar para Excel" description="Todos os dados do app no mesmo formato do modelo, mais uma aba de resumo.">
          <Button variant="secondary" icon={busy === 'export' ? spinner : <FileSpreadsheet className="h-4 w-4" />} disabled={busy !== null} onClick={() => void save('export')}>
            Exportar
          </Button>
        </SettingRow>
      </div>

      {analysis && (
        <ImportPreview
          key={analysis.token}
          analysis={analysis}
          onClose={() => {
            setAnalysis(null)
            void call('spreadsheet:cancel').catch(() => undefined)
          }}
          onDone={(created) => {
            setAnalysis(null)
            notifyDataChanged()
            toast.success(created > 0 ? `Importação concluída: ${plural(created, 'registro novo', 'registros novos')}.` : 'Importação concluída.')
          }}
          onRetry={() => {
            setAnalysis(null)
            void analyze()
          }}
        />
      )}
    </Card>
  )
}

interface PreviewProps {
  analysis: SpreadsheetAnalysis
  onClose: () => void
  onDone: (created: number) => void
  onRetry: () => void
}

function ImportPreview({ analysis, onClose, onDone, onRetry }: PreviewProps): ReactNode {
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [onlyValid, setOnlyValid] = useState(false)
  const [importing, setImporting] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const blocking = analysis.problems.filter((p) => p.blocking)
  const hasErrors = analysis.problems.length > 0
  const willCreate = analysis.totalCreated + selected.size
  const allowed = (analysis.canImport || (analysis.canImportValidOnly && onlyValid)) && willCreate > 0 && !failure

  const status = useMemo((): { tone: 'ok' | 'warn' | 'bad' | 'info'; text: string } => {
    if (blocking.length > 0) {
      return { tone: 'bad', text: 'A planilha tem problemas que impedem a importação. Corrija no Excel e escolha o arquivo de novo.' }
    }
    if (hasErrors) {
      return {
        tone: 'warn',
        text: analysis.canImportValidOnly
          ? `${plural(analysis.problems.length, 'problema encontrado', 'problemas encontrados')}. Corrija na planilha e escolha de novo, ou importe só as linhas válidas.`
          : `${plural(analysis.problems.length, 'problema encontrado', 'problemas encontrados')}. Corrija na planilha e escolha o arquivo de novo.`
      }
    }
    if (analysis.totalCreated === 0 && analysis.duplicates.length === 0) {
      return { tone: 'info', text: 'Nada novo para importar: a planilha está vazia ou tudo já existe no app.' }
    }
    if (analysis.totalCreated === 0) {
      return { tone: 'info', text: 'Tudo o que está na planilha parece já existir no app. Marque abaixo o que quiser incluir mesmo assim.' }
    }
    return { tone: 'ok', text: `Tudo certo! ${plural(analysis.totalCreated, 'registro novo será criado', 'registros novos serão criados')}.` }
  }, [analysis, blocking.length, hasErrors])

  const toggle = (id: string, on: boolean): void => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const runImport = async (): Promise<void> => {
    setImporting(true)
    setFailure(null)
    try {
      const r = await call('spreadsheet:import', {
        token: analysis.token,
        includeDuplicates: [...selected],
        onlyValid: hasErrors && onlyValid
      })
      onDone(r.totalCreated)
    } catch (e) {
      // O token é de uso único: depois de uma falha é preciso analisar de novo.
      setFailure((e as Error).message)
      setImporting(false)
    }
  }

  return (
    <Modal
      open
      title="Prévia da importação"
      width="max-w-4xl"
      onClose={() => {
        if (!importing) onClose()
      }}
      footer={
        <>
          <Button variant="ghost" disabled={importing} onClick={onClose}>
            Cancelar
          </Button>
          {failure ? (
            <Button icon={<FileUp className="h-4 w-4" />} onClick={onRetry}>
              Escolher planilha de novo
            </Button>
          ) : (
            <Button
              disabled={!allowed || importing}
              icon={importing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              onClick={() => void runImport()}
            >
              {importing ? 'Importando…' : willCreate > 0 ? `Importar ${plural(willCreate, 'registro', 'registros')}` : 'Importar'}
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-5 text-sm">
        {/* Foco inicial aqui: a prévia abre no topo, não na primeira caixa de marcar. */}
        <p data-autofocus tabIndex={-1} className="flex items-center gap-2 text-slate-500 outline-none dark:text-slate-400">
          <FileSpreadsheet className="h-4 w-4 shrink-0" />
          <span data-selectable className="truncate font-medium text-slate-700 dark:text-slate-200">
            {analysis.fileName}
          </span>
        </p>

        <StatusBanner tone={failure ? 'bad' : status.tone} text={failure ?? status.text} />

        {analysis.sheets.length > 0 && (
          <section>
            <h3 className="mb-2 font-semibold">Resumo por aba</h3>
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left">
                <thead className="bg-slate-50 text-xs text-slate-500 dark:bg-slate-800/60 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2 font-medium">Aba</th>
                    <th className="px-3 py-2 text-right font-medium">Novos</th>
                    <th className="px-3 py-2 text-right font-medium">Já existiam</th>
                    <th className="px-3 py-2 text-right font-medium">Possíveis duplicados</th>
                    <th className="px-3 py-2 text-right font-medium">Com erro</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
                  {analysis.sheets.map((s) => (
                    <tr key={s.sheet}>
                      <td className="px-3 py-2">{s.sheet}</td>
                      <Count value={s.created} className="font-medium text-receita" />
                      <Count value={s.reused} className="text-slate-500 dark:text-slate-400" />
                      <Count value={s.duplicates} className="text-amber-600 dark:text-amber-400" />
                      <Count value={s.errors} className="text-despesa" />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {hasErrors && (
          <section>
            <h3 className="mb-2 font-semibold">Problemas ({analysis.problems.length.toLocaleString('pt-BR')})</h3>
            <div className="max-h-72 overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left">
                <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2 font-medium">Aba</th>
                    <th className="px-3 py-2 text-right font-medium">Linha</th>
                    <th className="px-3 py-2 font-medium">Coluna</th>
                    <th className="px-3 py-2 font-medium">O que corrigir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {analysis.problems.slice(0, MAX_LISTED).map((p, i) => (
                    <tr key={i} className="align-top">
                      <td className="px-3 py-2 whitespace-nowrap">{p.sheet}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{p.row ?? '–'}</td>
                      <td className="px-3 py-2">{p.column ?? '–'}</td>
                      <td className="px-3 py-2" data-selectable>
                        {p.blocking && (
                          <span className="mr-1.5">
                            <Badge tone="red">Impede</Badge>
                          </span>
                        )}
                        {p.message}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {analysis.problems.length > MAX_LISTED && (
                <p className="px-3 py-2 text-xs text-slate-500">
                  … e mais {(analysis.problems.length - MAX_LISTED).toLocaleString('pt-BR')}. Corrija estes e analise de novo.
                </p>
              )}
            </div>
            {analysis.canImportValidOnly && (
              <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2.5 dark:bg-slate-800/60">
                <Checkbox
                  checked={onlyValid}
                  onChange={setOnlyValid}
                  label={
                    <span>
                      Importar só as linhas válidas{' '}
                      <span className="text-slate-500 dark:text-slate-400">
                        (linhas com erro, e as que dependem delas, ficam de fora)
                      </span>
                    </span>
                  }
                />
              </div>
            )}
          </section>
        )}

        {analysis.duplicates.length > 0 && blocking.length === 0 && (
          <section>
            <div className="mb-2 flex items-center justify-between gap-3">
              <h3 className="font-semibold">Possíveis duplicados ({analysis.duplicates.length.toLocaleString('pt-BR')})</h3>
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => setSelected(new Set(analysis.duplicates.map((d) => d.id)))}>
                  Marcar todos
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                  Desmarcar
                </Button>
              </div>
            </div>
            <p className="mb-2 text-slate-500 dark:text-slate-400">
              Já existe no app um registro igual (mesma data, valor e descrição). Eles ficam de fora, a menos que você marque.
            </p>
            <ul className="max-h-60 divide-y divide-slate-100 overflow-auto rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
              {analysis.duplicates.slice(0, MAX_LISTED).map((d) => (
                <li key={d.id} className="px-3 py-2">
                  <Checkbox
                    checked={selected.has(d.id)}
                    onChange={(on) => toggle(d.id, on)}
                    label={
                      <span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {d.sheet}, linha {d.row}:
                        </span>{' '}
                        {d.description}
                      </span>
                    }
                  />
                </li>
              ))}
            </ul>
            {analysis.duplicates.length > MAX_LISTED && (
              <p className="mt-1 text-xs text-slate-500">
                Mostrando {MAX_LISTED} de {analysis.duplicates.length.toLocaleString('pt-BR')}. “Marcar todos” inclui todos.
              </p>
            )}
          </section>
        )}
      </div>
    </Modal>
  )
}

function Count({ value, className }: { value: number; className: string }): ReactNode {
  return (
    <td className={cn('px-3 py-2 text-right', value > 0 ? className : 'text-slate-300 dark:text-slate-600')}>
      {value > 0 ? value.toLocaleString('pt-BR') : '–'}
    </td>
  )
}

function StatusBanner({ tone, text }: { tone: 'ok' | 'warn' | 'bad' | 'info'; text: string }): ReactNode {
  const styles = {
    ok: 'bg-green-50 text-green-800 dark:bg-green-500/10 dark:text-green-300',
    warn: 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300',
    bad: 'bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-red-300',
    info: 'bg-blue-50 text-blue-800 dark:bg-blue-500/10 dark:text-blue-300'
  }[tone]
  const Icon = { ok: CheckCircle2, warn: AlertTriangle, bad: XCircle, info: Info }[tone]
  return (
    <div role={tone === 'bad' ? 'alert' : 'status'} className={cn('flex items-start gap-2 rounded-lg px-4 py-3', styles)}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{text}</span>
    </div>
  )
}
