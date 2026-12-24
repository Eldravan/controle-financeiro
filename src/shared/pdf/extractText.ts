/**
 * Texto do PDF com a posição de cada pedaço na página.
 *
 * Só lê texto: nada é desenhado, e o JavaScript que houver no PDF nunca roda (o
 * pdf.js só o executa com um módulo à parte, que o app não inclui). A biblioteca
 * vem de fora para este código servir na janela isolada, nos testes e no script.
 *
 * Este arquivo não importa nada: o script de disfarce o carrega direto no Node.
 */

export interface PdfTextItem {
  text: string
  /** Distância da esquerda e do topo da página, em pontos. */
  x: number
  y: number
  width: number
  height: number
}

export interface PdfPage {
  width: number
  height: number
  items: PdfTextItem[]
}

export type PdfFailure = 'pede_senha' | 'senha_errada' | 'sem_texto' | 'corrompido' | 'grande_demais'
export type PdfResult = { ok: true; pages: PdfPage[] } | { ok: false; reason: PdfFailure }

export const PDF_LIMITS = { pages: 100, items: 200_000, chars: 2_000_000 }

/** Menos que isto não é extrato: é foto ou papel escaneado. */
const MIN_CHARS = 20

/** O pouco do pdf.js que é usado aqui. */
export interface PdfLibrary {
  getDocument(options: Record<string, unknown>): { promise: Promise<unknown>; destroy(): Promise<void> }
}
interface PdfDocument {
  numPages: number
  getPage(n: number): Promise<{
    getViewport(o: { scale: number }): { width: number; height: number; convertToViewportPoint(x: number, y: number): number[] }
    getTextContent(): Promise<{ items: Array<{ str?: string; transform?: number[]; width?: number; height?: number }> }>
    cleanup(): unknown
  }>
}

export async function extractPdfText(
  pdfjs: PdfLibrary,
  data: Uint8Array,
  password: string | null,
  limits: typeof PDF_LIMITS = PDF_LIMITS
): Promise<PdfResult> {
  const task = pdfjs.getDocument({
    data,
    ...(password == null ? {} : { password }),
    verbosity: 0,
    // Nada é buscado fora do arquivo, e nada é montado para desenhar.
    useWorkerFetch: false,
    useSystemFonts: false,
    useWasm: false,
    disableFontFace: true,
    enableXfa: false,
    isEvalSupported: false,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false
  })
  try {
    const doc = (await task.promise) as PdfDocument
    if (doc.numPages > limits.pages) return { ok: false, reason: 'grande_demais' }
    const pages: PdfPage[] = []
    let items = 0
    let chars = 0
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n)
      const viewport = page.getViewport({ scale: 1 })
      const out: PdfPage = { width: round(viewport.width), height: round(viewport.height), items: [] }
      for (const item of (await page.getTextContent()).items) {
        if (typeof item.str !== 'string' || !item.transform || item.str.trim() === '') continue
        items++
        chars += item.str.length
        if (items > limits.items || chars > limits.chars) return { ok: false, reason: 'grande_demais' }
        const [x, y] = viewport.convertToViewportPoint(item.transform[4]!, item.transform[5]!)
        out.items.push({ text: item.str, x: round(x!), y: round(y!), width: round(item.width ?? 0), height: round(item.height ?? 0) })
      }
      page.cleanup()
      pages.push(out)
    }
    return chars < MIN_CHARS ? { ok: false, reason: 'sem_texto' } : { ok: true, pages }
  } catch (err) {
    const { name, code } = (err ?? {}) as { name?: string; code?: number }
    if (name === 'PasswordException') return { ok: false, reason: code === 2 ? 'senha_errada' : 'pede_senha' }
    return { ok: false, reason: 'corrompido' }
  } finally {
    await task.destroy().catch(() => undefined)
  }
}

const round = (n: number): number => Math.round(n * 100) / 100
