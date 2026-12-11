import type { IpcChannel, IpcResult } from '../shared/ipc'

declare global {
  interface Window {
    api: {
      invoke(channel: IpcChannel, input?: unknown): Promise<IpcResult<unknown>>
    }
  }
}

export {}
