import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { ChevronsLeft, ChevronsRight, Landmark, Plus } from 'lucide-react'
import { NAV_ITEMS } from '@renderer/app/navigation'
import { cn } from '@renderer/lib/cn'
import { call } from '@renderer/lib/api'
import { useData } from '@renderer/lib/data'
import { Avatar } from '@renderer/components/ui/Avatar'

interface SidebarProps {
  collapsed: boolean
  canToggle: boolean
  onToggle: () => void
  onNewTransaction: () => void
}

export function Sidebar({ collapsed, canToggle, onToggle, onNewTransaction }: SidebarProps): ReactNode {
  // Perfil é opcional: sem nome e sem foto, o topo fica igual ao da 1.0.
  const { data: profile } = useData(() => call('profile:get'), [])
  const hasProfile = !!profile && (!!profile.name || !!profile.photoDataUrl)
  return (
    <aside
      className={cn(
        'flex shrink-0 flex-col border-r border-slate-200 bg-white transition-[width] duration-200 dark:border-slate-800 dark:bg-slate-900',
        collapsed ? 'w-[68px]' : 'w-64'
      )}
    >
      <div
        className={cn('flex h-16 items-center gap-2.5 px-4', collapsed && 'justify-center px-0')}
        title={collapsed && profile?.name ? profile.name : undefined}
      >
        {hasProfile ? (
          <Avatar profile={profile} className="h-9 w-9 text-sm" fallback={<Landmark className="h-5 w-5" />} />
        ) : (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white">
            <Landmark className="h-5 w-5" />
          </div>
        )}
        {!collapsed && (
          <div className="min-w-0 leading-tight">
            <div className="truncate text-sm font-semibold">{profile?.name ?? 'Controle Financeiro'}</div>
            <div className="truncate text-xs text-slate-500 dark:text-slate-400">
              {profile?.name ? 'Controle Financeiro · offline' : 'Pessoal · offline'}
            </div>
          </div>
        )}
      </div>

      <div className={cn('px-3 pb-3', collapsed && 'px-2.5')}>
        <button
          type="button"
          onClick={onNewTransaction}
          title="Nova movimentação (Ctrl+N)"
          className={cn(
            'flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-blue-600 text-sm font-medium text-white shadow-sm transition-colors hover:bg-blue-700',
            collapsed && 'px-0'
          )}
        >
          <Plus className="h-4 w-4" />
          {!collapsed && 'Nova movimentação'}
        </button>
      </div>

      <nav className="flex-1 space-y-0.5 overflow-y-auto px-3" aria-label="Menu principal">
        {NAV_ITEMS.map(({ path, label, icon: Icon }) => (
          <NavLink
            key={path}
            to={path}
            end={path === '/'}
            title={collapsed ? label : undefined}
            className={({ isActive }) =>
              cn(
                'flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors',
                collapsed && 'justify-center px-0',
                isActive
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
              )
            }
          >
            <Icon className="h-[18px] w-[18px] shrink-0" />
            {!collapsed && <span className="truncate">{label}</span>}
          </NavLink>
        ))}
      </nav>

      {canToggle && (
        <div className="border-t border-slate-100 p-3 dark:border-slate-800">
          <button
            type="button"
            onClick={onToggle}
            className={cn(
              'flex h-9 w-full items-center gap-2 rounded-lg px-3 text-sm text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800',
              collapsed && 'justify-center px-0'
            )}
            title={collapsed ? 'Expandir menu' : 'Recolher menu'}
          >
            {collapsed ? <ChevronsRight className="h-4 w-4" /> : <ChevronsLeft className="h-4 w-4" />}
            {!collapsed && 'Recolher menu'}
          </button>
        </div>
      )}
    </aside>
  )
}
