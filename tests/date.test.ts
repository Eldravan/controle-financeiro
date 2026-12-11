import { describe, expect, it } from 'vitest'
import {
  addDays,
  addMonths,
  clampDay,
  financialMonthOf,
  financialPeriod,
  formatDateBR,
  formatMonthLabel,
  isValidIsoDate,
  parseDateBR,
  todayIso
} from '@shared/date'

describe('datas DD/MM/AAAA', () => {
  it('formata ISO para o padrão brasileiro', () => {
    expect(formatDateBR('2026-12-11')).toBe('11/12/2026')
    expect(formatDateBR('inválida')).toBe('')
  })

  it('converte DD/MM/AAAA para ISO', () => {
    expect(parseDateBR('11/12/2026')).toBe('2026-12-11')
    expect(parseDateBR('1/2/2026')).toBe('2026-02-01')
    expect(parseDateBR('29/02/2028')).toBe('2028-02-29')
  })

  it('rejeita datas impossíveis', () => {
    expect(parseDateBR('30/02/2026')).toBeNull()
    expect(parseDateBR('29/02/2026')).toBeNull()
    expect(parseDateBR('31/04/2026')).toBeNull()
    expect(parseDateBR('2026-12-11')).toBeNull()
    expect(isValidIsoDate('2026-13-01')).toBe(false)
  })

  it('usa a data local para "hoje"', () => {
    expect(todayIso(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
  })
})

describe('aritmética de meses e dias', () => {
  it('soma meses atravessando anos', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    expect(addMonths('2026-01', -1)).toBe('2025-12')
    expect(addMonths('2026-03', 24)).toBe('2028-03')
    expect(addMonths('2026-03', -15)).toBe('2024-12')
  })

  it('ajusta dia ao tamanho do mês', () => {
    expect(clampDay(2026, 2, 31)).toBe('2026-02-28')
    expect(clampDay(2028, 2, 31)).toBe('2028-02-29')
    expect(clampDay(2026, 4, 31)).toBe('2026-04-30')
  })

  it('soma dias', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
  })

  it('rotula meses em português', () => {
    expect(formatMonthLabel('2026-03')).toBe('Março de 2026')
  })
})

describe('mês financeiro', () => {
  it('com dia 1 é o mês civil', () => {
    expect(financialPeriod('2026-02', 1)).toEqual({ start: '2026-02-01', end: '2026-02-28' })
    expect(financialPeriod('2026-12', 1)).toEqual({ start: '2026-12-01', end: '2026-12-31' })
  })

  it('com dia personalizado atravessa o mês', () => {
    expect(financialPeriod('2026-12', 5)).toEqual({ start: '2026-12-05', end: '2027-01-04' })
    expect(financialPeriod('2026-01', 28)).toEqual({ start: '2026-01-28', end: '2026-02-27' })
  })

  it('identifica o mês financeiro de uma data', () => {
    expect(financialMonthOf('2026-12-04', 5)).toBe('2026-11')
    expect(financialMonthOf('2026-12-05', 5)).toBe('2026-12')
    expect(financialMonthOf('2027-01-04', 5)).toBe('2026-12')
    expect(financialMonthOf('2026-12-31', 1)).toBe('2026-12')
  })

  it('valida o dia inicial', () => {
    expect(() => financialPeriod('2026-12', 0)).toThrow()
    expect(() => financialPeriod('2026-12', 29)).toThrow()
  })
})
