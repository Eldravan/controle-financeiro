import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '@shared/schemas/settings'
import { SettingsService } from '../src/main/services/settingsService'
import { createTestDb } from './helpers'

describe('SettingsService', () => {
  it('retorna os padrões em um banco novo', () => {
    expect(new SettingsService(createTestDb()).get()).toEqual(DEFAULT_SETTINGS)
  })

  it('atualiza parcialmente e mantém o restante', () => {
    const svc = new SettingsService(createTestDb())
    svc.update({ theme: 'escuro' })
    const s = svc.update({ hideValues: true })
    expect(s).toMatchObject({ theme: 'escuro', hideValues: true, monthStartDay: 1, currency: 'BRL' })
  })

  it('valida entradas', () => {
    const svc = new SettingsService(createTestDb())
    expect(() => svc.update({ monthStartDay: 31 })).toThrow()
    expect(() => svc.update({ monthStartDay: 2.5 })).toThrow()
    expect(() => svc.update({ theme: 'azul' as never })).toThrow()
    // Moeda e formato de data não podem ser alterados.
    expect(() => svc.update({ currency: 'USD' } as never)).toThrow()
  })

  it('ignora valores corrompidos no banco e usa o padrão', () => {
    const db = createTestDb()
    db.prepare("INSERT INTO settings (key, value) VALUES ('theme', '\"roxo\"'), ('monthStartDay', 'xx'), ('hideValues', 'true')").run()
    const s = new SettingsService(db).get()
    expect(s.theme).toBe('sistema')
    expect(s.monthStartDay).toBe(1)
    expect(s.hideValues).toBe(true)
  })
})
