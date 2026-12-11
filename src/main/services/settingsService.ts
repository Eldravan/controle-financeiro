import { transaction, type Db } from '../db/connection'
import {
  DEFAULT_SETTINGS,
  settingsSchema,
  settingsUpdateSchema,
  type Settings,
  type SettingsUpdate
} from '@shared/schemas/settings'

/**
 * Configurações do aplicativo, guardadas como chave/valor (JSON) na tabela settings.
 * Valores ausentes ou inválidos caem no padrão, nunca quebram a inicialização.
 */
export class SettingsService {
  constructor(private readonly db: Db) {}

  get(): Settings {
    const rows = this.db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>
    const merged: Record<string, unknown> = { ...DEFAULT_SETTINGS }
    for (const { key, value } of rows) {
      if (!(key in DEFAULT_SETTINGS)) continue
      try {
        merged[key] = JSON.parse(value)
      } catch {
        // valor corrompido: mantém o padrão
      }
    }
    // Moeda e formato de data são fixos.
    merged.currency = DEFAULT_SETTINGS.currency
    merged.dateFormat = DEFAULT_SETTINGS.dateFormat

    const parsed = settingsSchema.safeParse(merged)
    if (parsed.success) return parsed.data

    // Corrige campo a campo o que estiver inválido.
    const fixed: Record<string, unknown> = { ...merged }
    for (const issue of parsed.error.issues) {
      const key = issue.path[0]
      if (typeof key === 'string' && key in DEFAULT_SETTINGS) {
        fixed[key] = DEFAULT_SETTINGS[key as keyof Settings]
      }
    }
    return settingsSchema.parse(fixed)
  }

  update(input: SettingsUpdate): Settings {
    const changes = settingsUpdateSchema.parse(input)
    const upsert = this.db.prepare(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value'
    )
    transaction(this.db, () => {
      for (const [key, value] of Object.entries(changes)) {
        if (value !== undefined) upsert.run(key, JSON.stringify(value))
      }
    })
    return this.get()
  }
}
