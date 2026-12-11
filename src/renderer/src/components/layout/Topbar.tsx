import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { Eye, EyeOff, Moon, Sun } from 'lucide-react'
import { NAV_ITEMS } from '@renderer/app/navigation'
import { useSettings } from '@renderer/app/SettingsContext'
import { IconButton } from '@renderer/components/ui/Button'
import { formatDateBR, todayIso } from '@shared/date'

export function Topbar(): ReactNode {
  const { pathname } = useLocation()
  const { settings, isDark, update } = useSettings()
  const current = NAV_ITEMS.find((i) => (i.path === '/' ? pathname === '/' : pathname.startsWith(i.path)))

  return (
    <header className="flex h-16 shrink-0 items-center justify-between gap-4 border-b border-slate-200 bg-white/80 px-6 backdrop-blur dark:border-slate-800 dark:bg-slate-900/80">
      <div className="min-w-0">
        <h1 className="truncate text-lg font-semibold">{current?.label ?? 'Controle Financeiro'}</h1>
      </div>
      <div className="flex items-center gap-1">
        <span className="mr-3 hidden text-sm text-slate-500 sm:inline dark:text-slate-400">{formatDateBR(todayIso())}</span>
        <IconButton
          label={settings.hideValues ? 'Mostrar valores' : 'Ocultar valores'}
          onClick={() => void update({ hideValues: !settings.hideValues })}
        >
          {settings.hideValues ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
        </IconButton>
        <IconButton
          label={isDark ? 'Usar tema claro' : 'Usar tema escuro'}
          onClick={() => void update({ theme: isDark ? 'claro' : 'escuro' })}
        >
          {isDark ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
        </IconButton>
      </div>
    </header>
  )
}
