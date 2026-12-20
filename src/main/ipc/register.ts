import { ipcMain, type IpcMainInvokeEvent } from 'electron'
import { z, type ZodType } from 'zod'
import { DomainError } from '@shared/errors'
import type { IpcChannel, IpcInput, IpcOutput, IpcResult } from '@shared/ipc'

type Handler<C extends IpcChannel> = (input: IpcInput<C>) => IpcOutput<C>

/** Garante que a chamada vem da janela do próprio aplicativo. */
export type SenderGuard = (event: IpcMainInvokeEvent) => boolean

let isTrustedSender: SenderGuard = () => false

export function setSenderGuard(guard: SenderGuard): void {
  isTrustedSender = guard
}

/**
 * Registra um canal IPC: valida remetente e entrada (zod) e converte
 * exceções em resposta { ok: false, error } com mensagem em português.
 */
export function handle<C extends IpcChannel>(channel: C, schema: ZodType, handler: Handler<C>): void {
  ipcMain.handle(channel, (event, raw: unknown): IpcResult<IpcOutput<C>> => {
    const checked = check<C>(event, schema, raw)
    if (!checked.ok) return checked
    try {
      return { ok: true, data: handler(checked.input) }
    } catch (err) {
      return toError(channel, err)
    }
  })
}

type AsyncHandler<C extends IpcChannel> = (input: IpcInput<C>) => Promise<IpcOutput<C>>

/**
 * Igual a handle, para operações que esperam o usuário ou o disco (diálogos de arquivo).
 * Remetente e entrada são conferidos ANTES de qualquer diálogo abrir.
 */
export function handleAsync<C extends IpcChannel>(channel: C, schema: ZodType, handler: AsyncHandler<C>): void {
  ipcMain.handle(channel, async (event, raw: unknown): Promise<IpcResult<IpcOutput<C>>> => {
    const checked = check<C>(event, schema, raw)
    if (!checked.ok) return checked
    try {
      return { ok: true, data: await handler(checked.input) }
    } catch (err) {
      return toError(channel, err)
    }
  })
}

function check<C extends IpcChannel>(
  event: IpcMainInvokeEvent,
  schema: ZodType,
  raw: unknown
): { ok: true; input: IpcInput<C> } | { ok: false; error: string } {
  if (!isTrustedSender(event)) return { ok: false, error: 'Origem da solicitação não autorizada.' }
  const parsed = schema.safeParse(raw)
  if (!parsed.success) return { ok: false, error: formatZodError(parsed.error) }
  return { ok: true, input: parsed.data as IpcInput<C> }
}

function toError(channel: string, err: unknown): { ok: false; error: string } {
  if (err instanceof DomainError) return { ok: false, error: err.message }
  if (err instanceof z.ZodError) return { ok: false, error: formatZodError(err) }
  console.error(`[ipc] erro em ${channel}:`, err)
  return { ok: false, error: 'Ocorreu um erro inesperado ao processar a operação.' }
}

/** Esquema para canais sem entrada. */
export const noInput = z.undefined()

const FIELD_LABELS: Record<string, string> = {
  name: 'Nome',
  institution: 'Instituição',
  type: 'Tipo',
  nature: 'Natureza',
  initialBalanceCents: 'Saldo inicial',
  initialBalanceDate: 'Data do saldo inicial',
  color: 'Cor',
  notes: 'Observações',
  monthlyCreditCents: 'Valor mensal',
  creditDay: 'Dia do crédito',
  description: 'Descrição',
  amountCents: 'Valor',
  targetBalanceCents: 'Saldo real',
  categoryId: 'Categoria',
  accountId: 'Conta',
  fromAccountId: 'Conta de origem',
  toAccountId: 'Conta de destino',
  date: 'Data',
  dueDate: 'Vencimento',
  paymentMethod: 'Forma de pagamento',
  status: 'Status',
  merchant: 'Estabelecimento',
  icon: 'Ícone',
  kind: 'Tipo'
}

function formatZodError(error: z.ZodError): string {
  const first = error.issues[0]
  if (!first) return 'Dados inválidos.'
  const key = [...first.path].reverse().find((p) => typeof p === 'string' && p !== 'data')
  const label = typeof key === 'string' ? FIELD_LABELS[key] : undefined
  return label ? `${label}: ${first.message}` : first.message
}
