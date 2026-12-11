/**
 * Utilitários monetários. Todo valor monetário do sistema é representado
 * em centavos inteiros (number com Number.isSafeInteger) — nunca em float.
 */

export type Cents = number

const MAX_CENTS = Number.MAX_SAFE_INTEGER

export function assertCents(value: number, label = 'valor'): Cents {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`O ${label} deve ser um número inteiro de centavos.`)
  }
  return value
}

/** Soma valores em centavos garantindo que o resultado continue exato. */
export function sumCents(values: readonly Cents[]): Cents {
  let total = 0
  for (const v of values) {
    assertCents(v)
    total += v
    if (Math.abs(total) > MAX_CENTS) throw new RangeError('Valor total excede o limite suportado.')
  }
  return total
}

/**
 * Converte texto digitado pelo usuário em centavos.
 * Aceita "1.234,56", "1234,56", "1234.56", "R$ 10", "-5,5".
 * Retorna null se o texto não for um valor válido.
 */
export function parseBRL(input: string): Cents | null {
  let s = input.trim().replace(/^R\$\s*/i, '').replace(/\s/g, '')
  if (s === '') return null

  let negative = false
  if (s.startsWith('-')) {
    negative = true
    s = s.slice(1)
  }

  let intPart: string
  let decPart = ''

  if (s.includes(',')) {
    // Padrão brasileiro: pontos são milhares, vírgula é decimal.
    const parts = s.split(',')
    if (parts.length !== 2) return null
    intPart = parts[0]!.replace(/\./g, '')
    decPart = parts[1]!
    if (!/^\d{1,3}(\.\d{3})*$|^\d+$/.test(parts[0]!)) return null
  } else if (/^\d+\.\d{1,2}$/.test(s)) {
    // "1234.56": ponto como separador decimal (ex.: valor colado).
    const parts = s.split('.')
    intPart = parts[0]!
    decPart = parts[1]!
  } else {
    if (!/^\d{1,3}(\.\d{3})*$|^\d+$/.test(s)) return null
    intPart = s.replace(/\./g, '')
  }

  if (intPart === '') intPart = '0'
  if (!/^\d+$/.test(intPart) || !/^\d{0,2}$/.test(decPart)) return null

  const cents = Number(intPart) * 100 + Number(decPart.padEnd(2, '0'))
  if (!Number.isSafeInteger(cents)) return null
  return negative ? -cents : cents
}

const brlFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
})

/** Formata centavos como moeda brasileira: 123456 → "R$ 1.234,56". */
export function formatBRL(cents: Cents): string {
  assertCents(cents)
  // Divisão por 100 apenas para exibição; o Intl arredonda corretamente 2 casas.
  return brlFormatter.format(cents / 100).replace(/ /g, ' ')
}

/** Formata centavos sem o símbolo: 123456 → "1.234,56". */
export function formatDecimalBR(cents: Cents): string {
  assertCents(cents)
  const negative = cents < 0
  const abs = Math.abs(cents)
  const int = Math.floor(abs / 100)
  const dec = String(abs % 100).padStart(2, '0')
  const intStr = int.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${negative ? '-' : ''}${intStr},${dec}`
}

/**
 * Divide um total em N parcelas inteiras cuja soma é exatamente o total.
 * Os centavos restantes vão para as primeiras parcelas.
 * Ex.: 10000 em 3 → [3334, 3333, 3333].
 */
export function splitInstallments(total: Cents, count: number): Cents[] {
  assertCents(total, 'valor total')
  if (!Number.isInteger(count) || count < 1) {
    throw new RangeError('A quantidade de parcelas deve ser um inteiro maior que zero.')
  }
  if (total < 0) throw new RangeError('O valor total não pode ser negativo.')
  const base = Math.floor(total / count)
  const remainder = total - base * count
  return Array.from({ length: count }, (_, i) => base + (i < remainder ? 1 : 0))
}

/**
 * Percentual (0–100+) de parte sobre total, com 1 casa decimal,
 * calculado com inteiros. Retorna 0 quando total é 0.
 */
export function percentOf(part: Cents, total: Cents): number {
  assertCents(part)
  assertCents(total)
  if (total === 0) return 0
  return Math.round((part * 1000) / total) / 10
}
