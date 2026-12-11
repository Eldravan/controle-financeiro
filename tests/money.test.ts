import { describe, expect, it } from 'vitest'
import { formatBRL, formatDecimalBR, parseBRL, percentOf, splitInstallments, sumCents } from '@shared/money'

describe('parseBRL', () => {
  it.each([
    ['1.234,56', 123456],
    ['1234,56', 123456],
    ['1234,5', 123450],
    ['0,01', 1],
    ['10', 1000],
    ['R$ 1.500', 150000],
    ['R$ 1.500,00', 150000],
    ['1234.56', 123456],
    ['1.000.000,99', 100000099],
    ['-5,50', -550],
    ['  300  ', 30000]
  ])('"%s" → %i centavos', (input, expected) => {
    expect(parseBRL(input)).toBe(expected)
  })

  it.each(['', 'abc', '1,234,5', '12,345', '1.23.4', '1,2,3', '--5', '12.34.56'])('rejeita "%s"', (input) => {
    expect(parseBRL(input)).toBeNull()
  })

  it('não sofre erro de ponto flutuante', () => {
    // 0.1 + 0.2 em float = 0.30000000000000004; em centavos é exato.
    expect(sumCents([parseBRL('0,10')!, parseBRL('0,20')!])).toBe(30)
    expect(parseBRL('19,99')).toBe(1999)
    expect(parseBRL('1,15')).toBe(115)
  })
})

describe('formatação', () => {
  it('formata moeda brasileira', () => {
    expect(formatBRL(123456)).toBe('R$ 1.234,56')
    expect(formatBRL(5)).toBe('R$ 0,05')
    expect(formatBRL(0)).toBe('R$ 0,00')
    expect(formatBRL(-150000)).toBe('-R$ 1.500,00')
  })

  it('formata decimal sem símbolo', () => {
    expect(formatDecimalBR(123456789)).toBe('1.234.567,89')
    expect(formatDecimalBR(-7)).toBe('-0,07')
  })

  it('recusa valores não inteiros', () => {
    expect(() => formatBRL(10.5)).toThrow()
  })
})

describe('splitInstallments', () => {
  it('divide exatamente, sobra nas primeiras parcelas', () => {
    expect(splitInstallments(10000, 3)).toEqual([3334, 3333, 3333])
    expect(splitInstallments(100, 3)).toEqual([34, 33, 33])
    expect(splitInstallments(90000, 3)).toEqual([30000, 30000, 30000])
    expect(splitInstallments(1, 2)).toEqual([1, 0])
  })

  it('a soma das parcelas é sempre igual ao total', () => {
    for (const total of [1, 99, 1000, 12345, 999999, 7654321]) {
      for (let n = 1; n <= 24; n++) {
        const parts = splitInstallments(total, n)
        expect(parts).toHaveLength(n)
        expect(sumCents(parts)).toBe(total)
        expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1)
      }
    }
  })

  it('valida a quantidade de parcelas', () => {
    expect(() => splitInstallments(100, 0)).toThrow()
    expect(() => splitInstallments(100, 1.5)).toThrow()
    expect(() => splitInstallments(-100, 2)).toThrow()
  })
})

describe('percentOf', () => {
  it('calcula percentual com uma casa', () => {
    expect(percentOf(50, 200)).toBe(25)
    expect(percentOf(1, 3)).toBe(33.3)
    expect(percentOf(2, 3)).toBe(66.7)
    expect(percentOf(300, 200)).toBe(150)
    expect(percentOf(10, 0)).toBe(0)
  })
})
