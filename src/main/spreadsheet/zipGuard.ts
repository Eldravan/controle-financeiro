/**
 * Conferência do arquivo ANTES de entregá-lo à biblioteca de planilhas.
 * O .xlsx é um zip: lemos só o diretório central (sem descompactar nada) para
 * recusar arquivos grandes demais, "bombas de zip", macros e o que não for xlsx.
 */
import { DomainError } from '@shared/errors'

export const MAX_FILE_BYTES = 10 * 1024 * 1024
export const MAX_UNCOMPRESSED_BYTES = 200 * 1024 * 1024
const MAX_ENTRIES = 2_000

const EOCD_SIG = 0x06054b50
const CEN_SIG = 0x02014b50

export function assertSafeXlsx(buffer: Uint8Array): void {
  if (buffer.byteLength === 0) throw new DomainError('O arquivo está vazio.')
  if (buffer.byteLength > MAX_FILE_BYTES) {
    throw new DomainError('O arquivo passa de 10 MB. Divida a planilha em partes menores.')
  }
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
  if (buffer.byteLength >= 8 && view.getUint32(0, false) === 0xd0cf11e0) {
    throw new DomainError('Esta planilha está protegida por senha ou é do formato antigo .xls. Salve como .xlsx, sem senha, e tente de novo.')
  }
  if (buffer.byteLength < 22 || view.getUint32(0, true) !== 0x04034b50) {
    throw new DomainError('Este arquivo não é uma planilha .xlsx. Salve no Excel como "Pasta de Trabalho do Excel (.xlsx)".')
  }

  // Fim do diretório central: nos últimos 22 + 65535 bytes.
  let eocd = -1
  for (let i = buffer.byteLength - 22; i >= Math.max(0, buffer.byteLength - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === EOCD_SIG) {
      eocd = i
      break
    }
  }
  if (eocd < 0) throw new DomainError('O arquivo .xlsx está corrompido.')

  const entries = view.getUint16(eocd + 10, true)
  const cdOffset = view.getUint32(eocd + 16, true)
  if (entries > MAX_ENTRIES) throw new DomainError('O arquivo .xlsx tem partes demais para uma planilha.')

  const decoder = new TextDecoder()
  let pos = cdOffset
  let total = 0
  let hasWorkbook = false
  for (let n = 0; n < entries; n++) {
    if (pos + 46 > buffer.byteLength || view.getUint32(pos, true) !== CEN_SIG) {
      throw new DomainError('O arquivo .xlsx está corrompido.')
    }
    const flags = view.getUint16(pos + 8, true)
    const uncompressed = view.getUint32(pos + 24, true)
    const nameLen = view.getUint16(pos + 28, true)
    const extraLen = view.getUint16(pos + 30, true)
    const commentLen = view.getUint16(pos + 32, true)
    const name = decoder.decode(buffer.subarray(pos + 46, pos + 46 + nameLen)).toLowerCase()

    if (flags & 0x1) throw new DomainError('A planilha está protegida por senha. Remova a senha no Excel e tente de novo.')
    if (uncompressed === 0xffffffff) throw new DomainError('O arquivo .xlsx é grande demais.')
    total += uncompressed
    if (total > MAX_UNCOMPRESSED_BYTES) throw new DomainError('O conteúdo da planilha é grande demais.')
    if (name.endsWith('vbaproject.bin') || name.includes('macrosheets/') || name.endsWith('.bin') && name.includes('activex')) {
      throw new DomainError('A planilha tem macros. Por segurança, salve como .xlsx (sem macros) e tente de novo.')
    }
    if (name === 'xl/workbook.xml') hasWorkbook = true
    pos += 46 + nameLen + extraLen + commentLen
  }
  if (!hasWorkbook) {
    throw new DomainError('Este arquivo não é uma planilha .xlsx. Salve no Excel como "Pasta de Trabalho do Excel (.xlsx)".')
  }
}
