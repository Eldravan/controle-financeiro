import { z } from 'zod'
import { isValidIsoDate, isValidMonthKey } from '../date'

// Mensagens de validação em português.
z.config((z.locales as Record<string, () => Parameters<typeof z.config>[0]>)['ptBR']?.() ?? z.locales.pt())

/** Limite de segurança: R$ 1 trilhão em centavos. */
export const MAX_AMOUNT_CENTS = 100_000_000_000_000

export const idSchema = z.number({ error: 'Selecione um item válido.' }).int().positive()

export const isoDateSchema = z
  .string({ error: 'Informe uma data.' })
  .refine(isValidIsoDate, { message: 'Data inválida.' })

export const monthKeySchema = z.string().refine(isValidMonthKey, { message: 'Mês inválido.' })

export const positiveCentsSchema = z
  .number({ error: 'Informe um valor.' })
  .int({ message: 'Valor inválido.' })
  .positive({ message: 'O valor deve ser maior que zero.' })
  .max(MAX_AMOUNT_CENTS, { message: 'Valor muito alto.' })

export const centsSchema = z
  .number({ error: 'Informe um valor.' })
  .int({ message: 'Valor inválido.' })
  .min(-MAX_AMOUNT_CENTS, { message: 'Valor muito baixo.' })
  .max(MAX_AMOUNT_CENTS, { message: 'Valor muito alto.' })

export const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, { message: 'Cor inválida.' })

/** Texto opcional: vazio vira null. */
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, { message: `Use no máximo ${max} caracteres.` })
    .nullish()
    .transform((v) => (v ? v : null))

export const requiredText = (max: number, label: string) =>
  z
    .string({ error: `Informe ${label}.` })
    .trim()
    .min(1, { message: `Informe ${label}.` })
    .max(max, { message: `Use no máximo ${max} caracteres.` })

export const idInputSchema = z.object({ id: idSchema }).strict()
