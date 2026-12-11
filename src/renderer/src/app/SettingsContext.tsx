import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Settings, SettingsUpdate } from '@shared/schemas/settings'
import { call } from '@renderer/lib/api'

interface SettingsContextValue {
  settings: Settings
  isDark: boolean
  update: (changes: SettingsUpdate) => Promise<void>
}

const SettingsContext = createContext<SettingsContextValue | null>(null)

function useSystemDark(): boolean {
  const query = '(prefers-color-scheme: dark)'
  const [dark, setDark] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const mql = window.matchMedia(query)
    const onChange = (e: MediaQueryListEvent): void => setDark(e.matches)
    mql.addEventListener('change', onChange)
    return () => mql.removeEventListener('change', onChange)
  }, [])
  return dark
}

export function SettingsProvider({ initial, children }: { initial: Settings; children: ReactNode }): ReactNode {
  const [settings, setSettings] = useState(initial)
  const systemDark = useSystemDark()
  const isDark = settings.theme === 'escuro' || (settings.theme === 'sistema' && systemDark)

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark)
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light'
  }, [isDark])

  const update = useCallback(async (changes: SettingsUpdate) => {
    // Atualização otimista; em caso de erro, volta ao estado salvo.
    setSettings((prev) => ({ ...prev, ...changes }))
    try {
      setSettings(await call('settings:update', changes))
    } catch (err) {
      setSettings(await call('settings:get'))
      throw err
    }
  }, [])

  const value = useMemo(() => ({ settings, isDark, update }), [settings, isDark, update])
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext)
  if (!ctx) throw new Error('useSettings deve ser usado dentro de SettingsProvider')
  return ctx
}
