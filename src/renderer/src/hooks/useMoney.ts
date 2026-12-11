import { useCallback } from 'react'
import { formatBRL, type Cents } from '@shared/money'
import { useSettings } from '@renderer/app/SettingsContext'

/** Formata valores respeitando a preferência "Ocultar valores". */
export function useMoney(): (cents: Cents) => string {
  const { settings } = useSettings()
  return useCallback((cents: Cents) => (settings.hideValues ? 'R$ •••••' : formatBRL(cents)), [settings.hideValues])
}
