import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { FileDown, FileText, Loader2, Lock } from 'lucide-react'
import { addMonths, formatDateBR, formatMonthLabel, monthKeyOf, todayIso } from '@shared/date'
import type { CardView } from '@shared/schemas/cards'
import type { AccountView } from '@shared/schemas/finance'
import type { StatementAnalysis, StatementOpened, StatementTarget } from '@shared/schemas/statement'
import { call } from '@renderer/lib/api'
import { notifyDataChanged } from '@renderer/lib/data'
import { Button } from '@renderer/components/ui/Button'
import { Field, Select, TextInput } from '@renderer/components/ui/Form'
import { ErrorBox } from '@renderer/components/ui/Misc'
import { Modal } from '@renderer/components/ui/Modal'
import { useToast } from '@renderer/components/ui/Toast'
import { StatementPreview } from './StatementPreview'

type Opened = Extract<StatementOpened, { step: 'destino' }>
type Step =
  | { name: 'senha'; fileName: string; wrong: boolean }
  | { name: 'destino'; file: Opened }
  | { name: 'previa'; file: Opened; analysis: StatementAnalysis }

const toStep = (r: StatementOpened): Step =>
  r.step === 'senha' ? { name: 'senha', fileName: r.fileName, wrong: r.wrong } : { name: 'destino', file: r }

/** Botão "Importar extrato ou fatura" com todo o caminho: arquivo, senha, destino e prévia. */
export function ImportStatementButton({ cardId, variant = 'secondary' }: { cardId?: number; variant?: 'primary' | 'secondary' }): ReactNode {
  const toast = useToast()
  const [opening, setOpening] = useState(false)
  const [step, setStep] = useState<Step | null>(null)

  const open = async (): Promise<void> => {
    setOpening(true)
    try {
      const opened = await call('statements:open')
      if (opened) setStep(toStep(opened))
    } catch (e) {
      toast.error((e as Error).message)
    } finally {
      setOpening(false)
    }
  }

  const close = (): void => {
    setStep(null)
    // Descarta o arquivo e a análise que estão na memória do processo principal.
    void call('statements:cancel').catch(() => undefined)
  }

  const analyze = async (file: Opened, target: StatementTarget): Promise<void> => {
    setStep({ name: 'previa', file, analysis: await call('statements:analyze', target) })
  }

  return (
    <>
      <Button
        variant={variant}
        icon={opening ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
        disabled={opening}
        onClick={() => void open()}
      >
        {opening ? 'Lendo arquivo…' : 'Importar extrato ou fatura'}
      </Button>

      {step?.name === 'senha' && (
        <PasswordModal
          fileName={step.fileName}
          wrong={step.wrong}
          onClose={close}
          onOpened={(r) => setStep(toStep(r))}
          onFail={(message) => {
            close()
            toast.error(message)
          }}
        />
      )}
      {step?.name === 'destino' && (
        <TargetModal file={step.file} cardId={cardId} onClose={close} onChosen={(target) => analyze(step.file, target)} />
      )}
      {step?.name === 'previa' && (
        <StatementPreview
          key={step.analysis.token}
          analysis={step.analysis}
          onClose={close}
          onBack={() => setStep({ name: 'destino', file: step.file })}
          onMonth={(invoiceMonth) => analyze(step.file, { cardId: step.analysis.cardId, invoiceMonth })}
          onDone={(created) => {
            setStep(null)
            notifyDataChanged()
            toast.success(
              `${created === 1 ? '1 linha importada' : `${created.toLocaleString('pt-BR')} linhas importadas`}. Para desfazer, vá em Configurações.`
            )
          }}
        />
      )}
    </>
  )
}

function FileLine({ name }: { name: string }): ReactNode {
  return (
    <p className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
      <FileText className="h-4 w-4 shrink-0" />
      <span data-selectable className="truncate font-medium text-slate-700 dark:text-slate-200">
        {name}
      </span>
    </p>
  )
}

function PasswordModal({
  fileName,
  wrong,
  onClose,
  onOpened,
  onFail
}: {
  fileName: string
  wrong: boolean
  onClose: () => void
  onOpened: (r: StatementOpened) => void
  onFail: (message: string) => void
}): ReactNode {
  const [password, setPassword] = useState('')
  const [reading, setReading] = useState(false)

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (password === '' || reading) return
    setReading(true)
    try {
      onOpened(await call('statements:unlock', { password }))
      setPassword('')
    } catch (err) {
      onFail((err as Error).message)
    } finally {
      setReading(false)
    }
  }

  return (
    <Modal open title="PDF com senha" width="max-w-md" onClose={() => !reading && onClose()}>
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        <FileLine name={fileName} />
        <Field
          label="Senha do PDF"
          hint="A senha é usada só para abrir este arquivo. O app não guarda."
          error={wrong && password === '' ? 'A senha não confere. Tente de novo.' : null}
        >
          {(id) => (
            <TextInput id={id} type="password" autoComplete="off" maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} />
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={reading} onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="submit"
            disabled={password === '' || reading}
            icon={reading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
          >
            {reading ? 'Abrindo…' : 'Abrir'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

const lastKey = (file: Opened): string => `cf:ultimo:importar:${file.label}`

function TargetModal({
  file,
  cardId,
  onClose,
  onChosen
}: {
  file: Opened
  cardId?: number
  onClose: () => void
  onChosen: (target: StatementTarget) => Promise<void>
}): ReactNode {
  const isCard = file.target === 'cartao'
  const [options, setOptions] = useState<Array<AccountView | CardView> | null>(null)
  const [id, setId] = useState<number | ''>('')
  const [month, setMonth] = useState(file.invoiceMonth ?? '')
  const [error, setError] = useState<string | null>(null)
  const [working, setWorking] = useState(false)

  useEffect(() => {
    const load = isCard
      ? call('cards:list').then((l) => l.filter((c) => !c.archived))
      : call('accounts:list').then((l) => l.filter((a) => !a.archived && a.nature === 'convencional'))
    load.then(
      (list: Array<AccountView | CardView>) => {
        setOptions(list)
        // Só preenche quando não há dúvida: o cartão aberto na tela, o único que existe ou o usado da última vez.
        const last = Number(localStorage.getItem(lastKey(file)))
        const pick = list.find((x) => isCard && x.id === cardId) ?? list.find((x) => x.id === last) ?? (list.length === 1 ? list[0] : undefined)
        setId(pick?.id ?? '')
      },
      (e: Error) => setError(e.message)
    )
  }, [file, isCard, cardId])

  const base = monthKeyOf(file.closingDate ?? file.periodEnd ?? todayIso())
  const monthRequired = isCard && file.closingDate == null && file.invoiceMonth == null

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (id === '') return setError(isCard ? 'Escolha o cartão desta fatura.' : 'Escolha a conta deste extrato.')
    if (monthRequired && month === '') return setError('Escolha o mês em que a fatura vence.')
    setWorking(true)
    setError(null)
    try {
      localStorage.setItem(lastKey(file), String(id))
      await onChosen(isCard ? { cardId: id, invoiceMonth: month || null } : { accountId: id })
    } catch (err) {
      setError((err as Error).message)
      setWorking(false)
    }
  }

  return (
    <Modal open title={isCard ? 'Importar fatura do cartão' : 'Importar extrato da conta'} width="max-w-md" onClose={() => !working && onClose()}>
      <form onSubmit={(e) => void submit(e)} className="space-y-4">
        {error && <ErrorBox message={error} />}
        <div className="space-y-1.5 rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800/50">
          <FileLine name={file.fileName} />
          <p>
            <strong className="font-medium">{file.label}</strong> · {file.lineCount.toLocaleString('pt-BR')} {file.lineCount === 1 ? 'linha' : 'linhas'}
            {file.periodStart && file.periodEnd && ` · ${formatDateBR(file.periodStart)} a ${formatDateBR(file.periodEnd)}`}
          </p>
        </div>

        {options?.length === 0 ? (
          <ErrorBox
            message={isCard ? 'Cadastre primeiro o cartão, em Cartões, e importe de novo.' : 'Cadastre primeiro a conta, em Contas, e importe de novo.'}
          />
        ) : (
          <Field label={isCard ? 'Cartão' : 'Conta'} hint={isCard ? 'As compras entram neste cartão.' : 'As movimentações entram nesta conta.'}>
            {(fieldId) => (
              <Select id={fieldId} value={id} disabled={!options} onChange={(e) => setId(e.target.value ? Number(e.target.value) : '')}>
                <option value="">Selecione…</option>
                {options?.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}

        {isCard && options?.length !== 0 && (
          <Field
            label="Mês em que a fatura vence"
            hint={monthRequired ? 'Este arquivo não diz o mês. Veja no app do banco.' : `A fatura fecha em ${formatDateBR(file.closingDate ?? file.periodEnd!)}.`}
          >
            {(fieldId) => (
              <Select id={fieldId} value={month} onChange={(e) => setMonth(e.target.value)}>
                <option value="">{monthRequired ? 'Selecione…' : 'Calcular pelo fechamento'}</option>
                {[-1, 0, 1, 2, 3].map((d) => (
                  <option key={d} value={addMonths(base, d)}>
                    {formatMonthLabel(addMonths(base, d))}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={working} onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={working || !options || options.length === 0} icon={working && <Loader2 className="h-4 w-4 animate-spin" />}>
            {working ? 'Analisando…' : 'Ver prévia'}
          </Button>
        </div>
      </form>
    </Modal>
  )
}
