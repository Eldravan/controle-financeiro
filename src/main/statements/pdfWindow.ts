import { BrowserWindow } from 'electron'
import { z } from 'zod'
import { DomainError } from '@shared/errors'
import { PDF_LIMITS, type PdfResult } from '@shared/pdf/extractText'
import type { PdfTextReader } from './document'

const TIMEOUT_MS = 30_000

const number = z.number().finite()
/** A janela lê um arquivo não confiável: o que ela devolve também é conferido. */
const resultSchema = z.union([
  z.object({ ok: z.literal(false), reason: z.enum(['pede_senha', 'senha_errada', 'sem_texto', 'corrompido', 'grande_demais']) }),
  z.object({
    ok: z.literal(true),
    pages: z
      .array(
        z.object({
          width: number,
          height: number,
          items: z.array(z.object({ text: z.string(), x: number, y: number, width: number, height: number })).max(PDF_LIMITS.items)
        })
      )
      .max(PDF_LIMITS.pages)
  })
])

/**
 * Lê o PDF numa janela oculta e isolada: sandbox do sistema, sem preload, sem Node
 * e sem IPC. A rede já é bloqueada para o app inteiro. A janela é destruída no fim,
 * inclusive se o PDF travar a leitura.
 */
export function createPdfReader(pageUrl: string, timeoutMs = TIMEOUT_MS): PdfTextReader {
  return async (bytes, password) => {
    const win = new BrowserWindow({
      show: false,
      width: 100,
      height: 100,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInWorker: false,
        webSecurity: true,
        spellcheck: false,
        devTools: false,
        backgroundThrottling: false,
        disableDialogs: true
      }
    })
    let timer: NodeJS.Timeout | undefined
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new DomainError('O PDF demorou demais para abrir. Baixe um período menor.')), timeoutMs)
      })
      const read = async (): Promise<PdfResult> => {
        await win.loadURL(pageUrl)
        const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64')
        const raw: unknown = await win.webContents.executeJavaScript(`window.readPdf(${JSON.stringify(data)}, ${JSON.stringify(password)})`)
        const parsed = resultSchema.safeParse(raw)
        return parsed.success ? parsed.data : { ok: false, reason: 'corrompido' }
      }
      // Se a janela cair, o Electron devolve um erro técnico: vira a mensagem de sempre.
      const reading = read().catch((): PdfResult => ({ ok: false, reason: 'corrompido' }))
      return await Promise.race([reading, timeout])
    } finally {
      if (timer) clearTimeout(timer)
      win.destroy()
    }
  }
}
