import { z } from 'zod'

export const themeSchema = z.enum(['claro', 'escuro', 'sistema'])

export const settingsSchema = z.object({
  /** Moeda fixa do sistema. */
  currency: z.literal('BRL'),
  /** Formato fixo de exibição de datas. */
  dateFormat: z.literal('DD/MM/AAAA'),
  theme: themeSchema,
  /** Dia em que começa o mês financeiro (planejamento). 1 = mês civil. */
  monthStartDay: z.number().int().min(1).max(28),
  /** Oculta valores monetários na tela (privacidade ao compartilhar a tela). */
  hideValues: z.boolean(),
  /** Menu lateral recolhido. */
  sidebarCollapsed: z.boolean()
})

export type Settings = z.infer<typeof settingsSchema>
export type Theme = z.infer<typeof themeSchema>

/** Campos que o usuário pode alterar. Moeda e formato de data são fixos. */
export const settingsUpdateSchema = settingsSchema
  .omit({ currency: true, dateFormat: true })
  .partial()
  .strict()

export type SettingsUpdate = z.infer<typeof settingsUpdateSchema>

export const DEFAULT_SETTINGS: Settings = {
  currency: 'BRL',
  dateFormat: 'DD/MM/AAAA',
  theme: 'sistema',
  monthStartDay: 1,
  hideValues: false,
  sidebarCollapsed: false
}
