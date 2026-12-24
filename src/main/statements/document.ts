import { DomainError } from '@shared/errors'
import type { PdfFailure, PdfPage, PdfResult } from '@shared/pdf/extractText'
import { parseCsv, type CsvTable } from './csv'
import { MAX_STATEMENT_BYTES } from './limits'
import { looksLikeOfx, parseOfx, type OfxStatement } from './ofx'
import { decodeText } from './text'

/** Conteúdo do arquivo já lido, ainda sem saber de qual banco é. */
export type StatementDocument =
  | { kind: 'ofx'; statements: OfxStatement[] }
  | { kind: 'csv'; table: CsvTable }
  | { kind: 'pdf'; pages: PdfPage[] }

export type PdfTextReader = (bytes: Uint8Array, password: string | null) => Promise<PdfResult>

/** O PDF tem senha: a tela pede e tenta de novo. */
export class PdfPasswordError extends DomainError {
  constructor(readonly wrong: boolean) {
    super(wrong ? 'A senha do PDF não confere. Tente de novo.' : 'Este PDF tem senha. Digite a senha para abrir.')
    this.name = 'PdfPasswordError'
  }
}

const PDF_MESSAGES: Record<Exclude<PdfFailure, 'pede_senha' | 'senha_errada'>, string> = {
  sem_texto: 'Este PDF é uma imagem (foto ou papel escaneado). O app só lê o PDF baixado direto do banco.',
  corrompido: 'Não deu para abrir este PDF. Ele pode estar corrompido: baixe de novo no site do banco.',
  grande_demais: 'Este PDF é grande demais. Baixe um período menor.'
}

/** Descobre o formato pelo conteúdo, nunca pelo nome nem pela extensão. */
export async function readDocument(bytes: Uint8Array, readPdf: PdfTextReader, password: string | null = null): Promise<StatementDocument> {
  if (bytes.byteLength === 0) throw new DomainError('O arquivo está vazio.')
  if (bytes.byteLength > MAX_STATEMENT_BYTES) throw new DomainError('O arquivo passa de 20 MB. Baixe um período menor.')

  if (isPdf(bytes)) {
    const result = await readPdf(bytes, password)
    if (result.ok) return { kind: 'pdf', pages: result.pages }
    if (result.reason === 'pede_senha' || result.reason === 'senha_errada') throw new PdfPasswordError(result.reason === 'senha_errada')
    throw new DomainError(PDF_MESSAGES[result.reason])
  }
  const text = decodeText(bytes)
  if (looksLikeOfx(text)) return { kind: 'ofx', statements: parseOfx(text) }
  if (/^\s*</.test(text)) throw new DomainError('O app não reconhece este arquivo. Use o OFX, CSV ou PDF baixado do banco.')
  return { kind: 'csv', table: parseCsv(text) }
}

function isPdf(bytes: Uint8Array): boolean {
  // O cabeçalho pode vir depois de alguns bytes soltos.
  return Buffer.from(bytes.buffer, bytes.byteOffset, Math.min(bytes.byteLength, 1024)).includes('%PDF-')
}
