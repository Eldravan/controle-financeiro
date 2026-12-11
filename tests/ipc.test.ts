import { beforeAll, describe, expect, it, vi } from 'vitest'
import { IPC_CHANNELS, type IpcResult } from '@shared/ipc'
import { createServices } from '../src/main/services'
import { createTestDb } from './helpers'

type Fn = (event: unknown, input: unknown) => IpcResult<unknown>
const handlers = new Map<string, Fn>()

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: Fn) => handlers.set(channel, fn) }
}))

const trusted = { trusted: true }
const stranger = { trusted: false }

beforeAll(async () => {
  const { registerIpcHandlers } = await import('../src/main/ipc')
  const { setSenderGuard } = await import('../src/main/ipc/register')
  setSenderGuard((e) => (e as unknown as { trusted: boolean }).trusted)
  registerIpcHandlers(createServices(createTestDb(), { version: 'test', databasePath: ':memory:' }, () => '2026-12-11'))
})

describe('Camada IPC', () => {
  it('todo canal da lista branca tem um tratador, e só eles', () => {
    expect([...handlers.keys()].sort()).toEqual([...IPC_CHANNELS].sort())
  })

  it('recusa chamadas de origem desconhecida em todos os canais', () => {
    for (const channel of IPC_CHANNELS) {
      expect(handlers.get(channel)!(stranger, undefined), channel).toEqual({ ok: false, error: 'Origem da solicitação não autorizada.' })
    }
  })

  it('recusa entradas com campos inesperados ou tipos errados, sem lançar exceção', () => {
    for (const channel of IPC_CHANNELS) {
      const r1 = handlers.get(channel)!(trusted, { campoInesperado: 1 })
      expect(r1.ok, channel).toBe(false)
      const r2 = handlers.get(channel)!(trusted, 'texto')
      expect(r2.ok, channel).toBe(false)
    }
  })

  it('aceita chamada válida e devolve erros de negócio em português', () => {
    expect(handlers.get('accounts:list')!(trusted, undefined)).toEqual({ ok: true, data: [] })
    const r = handlers.get('accounts:delete')!(trusted, { id: 999 })
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).toMatch(/[Cc]onta/)
    const bad = handlers.get('transactions:create')!(trusted, { kind: 'despesa' })
    expect(bad.ok).toBe(false)
  })
})
