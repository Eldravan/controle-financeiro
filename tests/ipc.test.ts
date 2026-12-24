import { beforeAll, describe, expect, it, vi } from 'vitest'
import { IPC_CHANNELS, type IpcResult } from '@shared/ipc'
import { createServices } from '../src/main/services'
import { createTestDb } from './helpers'
import { pngHeader } from './images'

type Fn = (event: unknown, input: unknown) => IpcResult<unknown> | Promise<IpcResult<unknown>>
const handlers = new Map<string, Fn>()

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, fn: Fn) => handlers.set(channel, fn) }
}))

/** Diálogos falsos: nada toca o disco de verdade. */
const files = {
  saveAnswer: 'Minha planilha.xlsx' as string | null,
  saved: [] as Array<{ defaultName: string; bytes: Uint8Array }>,
  openAnswer: null as { fileName: string; content: Uint8Array } | null,
  openGate: null as Promise<void> | null,
  async save(defaultName: string, content: () => Promise<Uint8Array>): Promise<string | null> {
    if (!this.saveAnswer) return null
    this.saved.push({ defaultName, bytes: await content() })
    return this.saveAnswer
  },
  async open(): Promise<{ fileName: string; content: Uint8Array } | null> {
    if (this.openGate) await this.openGate
    return this.openAnswer
  },
  statementAnswer: null as { fileName: string; content: Uint8Array } | null,
  async openStatement(): Promise<{ fileName: string; content: Uint8Array } | null> {
    return this.statementAnswer
  },
  imageAnswer: null as Uint8Array | null,
  async openImage(): Promise<Uint8Array | null> {
    return this.imageAnswer
  }
}

const trusted = { trusted: true }
const stranger = { trusted: false }

beforeAll(async () => {
  const { registerIpcHandlers } = await import('../src/main/ipc')
  const { setSenderGuard } = await import('../src/main/ipc/register')
  setSenderGuard((e) => (e as unknown as { trusted: boolean }).trusted)
  registerIpcHandlers(createServices(createTestDb(), { version: 'test', databasePath: ':memory:' }, () => '2026-12-11'), {
    files,
    processPhoto: async () => pngHeader(200, 100),
    readPdf: async (_bytes, password) => ({ ok: false, reason: password === null ? 'pede_senha' : password === 'certa' ? 'sem_texto' : 'senha_errada' })
  })
})

describe('Camada IPC', () => {
  it('todo canal da lista branca tem um tratador, e só eles', () => {
    expect([...handlers.keys()].sort()).toEqual([...IPC_CHANNELS].sort())
  })

  it('recusa chamadas de origem desconhecida em todos os canais', async () => {
    for (const channel of IPC_CHANNELS) {
      expect(await handlers.get(channel)!(stranger, undefined), channel).toEqual({ ok: false, error: 'Origem da solicitação não autorizada.' })
    }
  })

  it('recusa entradas com campos inesperados ou tipos errados, sem lançar exceção', async () => {
    for (const channel of IPC_CHANNELS) {
      const r1 = await handlers.get(channel)!(trusted, { campoInesperado: 1 })
      expect(r1.ok, channel).toBe(false)
      const r2 = await handlers.get(channel)!(trusted, 'texto')
      expect(r2.ok, channel).toBe(false)
    }
  })

  it('aceita chamada válida e devolve erros de negócio em português', async () => {
    expect(await handlers.get('accounts:list')!(trusted, undefined)).toEqual({ ok: true, data: [] })
    const r = await handlers.get('accounts:delete')!(trusted, { id: 999 })
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).toMatch(/[Cc]onta/)
    const bad = await handlers.get('transactions:create')!(trusted, { kind: 'despesa' })
    expect(bad.ok).toBe(false)
  })
})

describe('Canais da planilha', () => {
  const call = async (channel: string, input?: unknown): Promise<IpcResult<unknown>> => handlers.get(channel)!(trusted, input)

  it('salva o modelo pelo diálogo do processo principal e devolve só o nome do arquivo', async () => {
    files.saveAnswer = 'Modelo.xlsx'
    const r = await call('spreadsheet:template')
    expect(r).toEqual({ ok: true, data: { saved: true, fileName: 'Modelo.xlsx' } })
    const last = files.saved.at(-1)!
    expect(last.defaultName).toBe('Modelo-Controle-Financeiro.xlsx')
    expect(Buffer.from(last.bytes.subarray(0, 2)).toString()).toBe('PK')
  })

  it('exportação sugere nome com a data e respeita o cancelamento', async () => {
    files.saveAnswer = 'x.xlsx'
    await call('spreadsheet:export')
    expect(files.saved.at(-1)!.defaultName).toBe('Controle-Financeiro-2026-12-11.xlsx')
    files.saveAnswer = null
    expect(await call('spreadsheet:export')).toEqual({ ok: true, data: { saved: false } })
  })

  it('analisar com diálogo cancelado devolve null', async () => {
    files.openAnswer = null
    expect(await call('spreadsheet:analyze')).toEqual({ ok: true, data: null })
  })

  it('analisa, importa só com o token e nunca aceita dados vindos da interface', async () => {
    files.saveAnswer = 'Modelo.xlsx'
    await call('spreadsheet:template')
    files.openAnswer = { fileName: 'Modelo.xlsx', content: files.saved.at(-1)!.bytes }
    const a = await call('spreadsheet:analyze')
    expect(a.ok).toBe(true)
    const analysis = (a as { data: { token: string; fileName: string } }).data
    expect(analysis.fileName).toBe('Modelo.xlsx')
    expect(JSON.stringify(analysis)).not.toMatch(/[A-Za-z]:\\|\/Users\//)

    // Campos extras (como linhas montadas pela interface) são recusados.
    const extra = await call('spreadsheet:import', { token: analysis.token, rows: [['x']] })
    expect(extra.ok).toBe(false)
    const bogus = await call('spreadsheet:import', { token: '00000000-0000-4000-8000-000000000000' })
    expect(bogus).toEqual({ ok: false, error: 'Esta análise não vale mais. Escolha a planilha de novo.' })
    expect((await call('spreadsheet:import', { token: 'não-é-uuid' })).ok).toBe(false)

    const imported = await call('spreadsheet:import', { token: analysis.token })
    expect(imported.ok).toBe(true)
    // Token de uso único.
    expect((await call('spreadsheet:import', { token: analysis.token })).ok).toBe(false)
  })

  it('cancelar descarta a análise pendente', async () => {
    files.openAnswer = { fileName: 'Modelo.xlsx', content: files.saved.at(-1)!.bytes }
    const a = (await call('spreadsheet:analyze')) as { ok: true; data: { token: string } }
    expect(await call('spreadsheet:cancel')).toEqual({ ok: true, data: undefined })
    expect((await call('spreadsheet:import', { token: a.data.token })).ok).toBe(false)
  })

  it('arquivo que não é planilha vira mensagem em português', async () => {
    files.openAnswer = { fileName: 'falso.xlsx', content: new TextEncoder().encode('isto não é um xlsx') }
    const r = await call('spreadsheet:analyze')
    expect(r.ok).toBe(false)
    expect((r as { error: string }).error).not.toMatch(/inesperado/)
  })

  it('só um diálogo de planilha por vez', async () => {
    let release!: () => void
    files.openGate = new Promise((res) => (release = res))
    files.openAnswer = null
    const first = call('spreadsheet:analyze')
    const second = await call('spreadsheet:export')
    expect(second).toEqual({ ok: false, error: 'Já existe uma janela de arquivo aberta. Termine ou cancele ela primeiro.' })
    release()
    expect(await first).toEqual({ ok: true, data: null })
    files.openGate = null
  })
})

describe('Canais do perfil', () => {
  const call = async (channel: string, input?: unknown): Promise<IpcResult<unknown>> => handlers.get(channel)!(trusted, input)

  it('começa vazio, como na 1.0', async () => {
    expect(await call('profile:get')).toEqual({ ok: true, data: { name: null, photoDataUrl: null } })
  })

  it('troca o nome e recusa nome longo demais', async () => {
    expect(await call('profile:setName', { name: '  Ana   Maria ' })).toEqual({ ok: true, data: { name: 'Ana Maria', photoDataUrl: null } })
    expect((await call('profile:setName', { name: 'x'.repeat(61) })).ok).toBe(false)
    expect((await call('profile:setName', { name: 'Ana', photo: 'x' })).ok).toBe(false)
  })

  it('foto: cancelar não muda nada; escolher grava; remover apaga', async () => {
    files.imageAnswer = null
    expect(await call('profile:choosePhoto')).toEqual({ ok: true, data: null })
    files.imageAnswer = pngHeader(1200, 800)
    const r = (await call('profile:choosePhoto')) as { ok: true; data: { photoDataUrl: string } }
    expect(r.data.photoDataUrl).toMatch(/^data:image\/png;base64,/)
    const removed = (await call('profile:removePhoto')) as { ok: true; data: { photoDataUrl: string | null } }
    expect(removed.data.photoDataUrl).toBeNull()
  })

  it('arquivo que não é imagem vira mensagem em português', async () => {
    files.imageAnswer = new TextEncoder().encode('não sou uma imagem, só pareço com uma')
    expect(await call('profile:choosePhoto')).toEqual({ ok: false, error: 'Este arquivo não é uma imagem PNG, JPG ou WebP válida.' })
  })
})

describe('Canais do extrato e da fatura', () => {
  const call = async (channel: string, input?: unknown): Promise<IpcResult<unknown>> => handlers.get(channel)!(trusted, input)
  const file = (text: string) => ({ fileName: 'arquivo.bin', content: new TextEncoder().encode(text) })

  it('abre, analisa, importa, aprende a categoria e desfaz', async () => {
    files.statementAnswer = null
    expect(await call('statements:open')).toEqual({ ok: true, data: null })
    expect(await call('statements:analyze', { cardId: 1 })).toEqual({ ok: false, error: 'Escolha o arquivo de novo.' })

    const card = (await call('cards:create', { name: 'Teste', limitCents: 100_000, closingDay: 3, dueDay: 10, color: '#8b5cf6' })) as {
      data: { id: number }
    }
    files.statementAnswer = file('date,title,amount\n2026-11-20,Loja Inventada - Parcela 1/2,10.00')
    expect(await call('statements:open')).toMatchObject({ ok: true, data: { step: 'destino', target: 'cartao', closingDate: null, lineCount: 1 } })
    expect(await call('statements:analyze', { cardId: card.data.id })).toMatchObject({ ok: false, error: expect.stringMatching(/mês/) })
    const a = (await call('statements:analyze', { cardId: card.data.id, invoiceMonth: '2026-12' })) as {
      data: { token: string; rows: Array<{ id: string }> }
    }
    const categories = (await call('categories:list')) as { data: Array<{ id: number; kind: string; name: string }> }
    const [first, second] = categories.data.filter((c) => c.kind === 'despesa')
    const input = { token: a.data.token, typedTotalCents: 1_000, rows: [{ id: a.data.rows[0]!.id, type: 'compra', categoryId: first!.id }] }
    // Valor ou data vindos da interface são recusados.
    expect((await call('statements:import', { ...input, rows: [{ ...input.rows[0], amountCents: 1 }] })).ok).toBe(false)
    const done = (await call('statements:import', input)) as { data: { batchId: number; created: number } }
    expect(done.data.created).toBe(1)
    expect((await call('statements:import', input)).ok).toBe(false)
    expect((await call('statements:analyze', { cardId: card.data.id, invoiceMonth: '2026-12' })).ok).toBe(false)

    const rules = (await call('categoryRules:list')) as { data: Array<{ id: number; label: string; categoryId: number }> }
    expect(rules.data).toEqual([expect.objectContaining({ label: 'Loja Inventada', categoryId: first!.id })])
    expect(await call('categoryRules:update', { id: rules.data[0]!.id, categoryId: second!.id })).toMatchObject({ ok: true })
    expect(await call('categoryRules:delete', { id: rules.data[0]!.id })).toMatchObject({ ok: true })
    expect(await call('statements:undo', { id: done.data.batchId })).toEqual({ ok: true, data: { removed: 1 } })
    expect(await call('statements:batches')).toEqual({ ok: true, data: [] })
  })

  it('PDF com senha: pede, avisa quando está errada e descarta o arquivo no fim', async () => {
    files.statementAnswer = file('%PDF-1.7 inventado')
    expect(await call('statements:open')).toEqual({ ok: true, data: { step: 'senha', fileName: 'arquivo.bin', wrong: false } })
    expect(await call('statements:unlock', { password: 'errada' })).toEqual({ ok: true, data: { step: 'senha', fileName: 'arquivo.bin', wrong: true } })
    expect(await call('statements:unlock', { password: 'certa' })).toMatchObject({ ok: false, error: expect.stringMatching(/imagem/) })
    expect(await call('statements:unlock', { password: 'certa' })).toEqual({ ok: false, error: 'Escolha o arquivo de novo.' })
  })
})
