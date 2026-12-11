import type { IpcChannel, IpcInput, IpcOutput } from '@shared/ipc'

type Args<C extends IpcChannel> = IpcInput<C> extends void ? [] : [input: IpcInput<C>]

/**
 * Chamada tipada ao processo principal. Lança Error com a mensagem
 * (em português) devolvida pela camada de regras de negócio.
 */
export async function call<C extends IpcChannel>(channel: C, ...args: Args<C>): Promise<IpcOutput<C>> {
  const result = await window.api.invoke(channel, args[0])
  if (!result.ok) throw new Error(result.error)
  return result.data as IpcOutput<C>
}
