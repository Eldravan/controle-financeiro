import { contextBridge, ipcRenderer } from 'electron'
import { IPC_CHANNELS, type IpcChannel, type IpcResult } from '@shared/ipc'

const allowed = new Set<string>(IPC_CHANNELS)

/**
 * Única superfície exposta à interface. Só aceita canais da lista branca;
 * a interface nunca recebe acesso a Node, ao sistema de arquivos ou ao banco.
 */
const api = {
  invoke(channel: IpcChannel, input?: unknown): Promise<IpcResult<unknown>> {
    if (!allowed.has(channel)) {
      return Promise.resolve({ ok: false, error: 'Canal não permitido.' })
    }
    return ipcRenderer.invoke(channel, input)
  }
}

contextBridge.exposeInMainWorld('api', Object.freeze(api))
