import { z } from 'zod'

export const PROFILE_NAME_MAX = 60

/** Perfil opcional. Sem nome e sem foto, o app aparece como na 1.0. */
export interface Profile {
  name: string | null
  /** data:image/png;base64,… (já reduzida para no máximo 256×256), ou null. */
  photoDataUrl: string | null
}

export const profileNameSchema = z
  .object({
    /** Vazio remove o nome. */
    name: z
      .string()
      .max(200)
      .transform((s) => s.replace(/\s+/g, ' ').trim())
      .pipe(z.string().max(PROFILE_NAME_MAX, `O nome pode ter até ${PROFILE_NAME_MAX} letras.`))
  })
  .strict()
export type ProfileNameInput = z.input<typeof profileNameSchema>
