import { DomainError } from '@shared/errors'
import { MAX_AMOUNT_CENTS } from '@shared/schemas/common'
import { isValidIsoDate } from '@shared/date'

/**
 * Bytes → texto. Os bancos costumam declarar uma codificação e gravar outra, então
 * vale o conteúdo: se for UTF-8 válido, é UTF-8; se não, é Windows-1252.
 */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes)
  }
  if (text.includes('\0')) throw new DomainError('Este arquivo não é um extrato em texto.')
  return text
}

/**
 * Valor em texto → centavos inteiros, sem passar por número quebrado. Só aceita o
 * que não deixa dúvida: na dúvida devolve null, e quem chamou recusa o arquivo.
 */
export function parseCents(raw: string, decimal: '.' | ','): number | null {
  const text = raw.replace(/[\s\u00a0]/g, '').replace(/^([+-]?)R\$([+-]?)/, '$1$2').replace('−', '-')
  const thousands = decimal === '.' ? ',' : '.'
  const m = new RegExp(`^([+-]?)(\\d{1,15}|\\d{1,3}(?:\\${thousands}\\d{3}){1,4})(?:\\${decimal}(\\d{1,8}))?$`).exec(text)
  if (!m) return null
  const fraction = (m[3] ?? '').padEnd(2, '0')
  if (/[1-9]/.test(fraction.slice(2))) return null
  const cents = Number(m[2]!.replaceAll(thousands, '') + fraction.slice(0, 2))
  if (!Number.isSafeInteger(cents) || cents > MAX_AMOUNT_CENTS) return null
  return m[1] === '-' && cents !== 0 ? -cents : cents
}

/** Valida e monta AAAA-MM-DD. */
export function isoFrom(year: string, month: string, day: string): string | null {
  const iso = `${year}-${month}-${day}`
  return isValidIsoDate(iso) ? iso : null
}
