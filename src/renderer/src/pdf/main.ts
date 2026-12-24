/**
 * Página da janela isolada que lê PDFs (ver src/main/statements/pdfWindow.ts).
 * Não tem interface nem acesso ao resto do app: recebe os bytes e devolve o texto.
 */
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import { extractPdfText, type PdfLibrary, type PdfResult } from '@shared/pdf/extractText'

declare global {
  interface Window {
    readPdf: (base64: string, password: string | null) => Promise<PdfResult>
  }
}

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

window.readPdf = (base64, password) => {
  const raw = atob(base64)
  const data = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) data[i] = raw.charCodeAt(i)
  return extractPdfText(pdfjs as unknown as PdfLibrary, data, password)
}
