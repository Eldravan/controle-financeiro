import { useEffect, type ReactNode } from 'react'
import { Outlet } from 'react-router-dom'
import { useSettings } from '@renderer/app/SettingsContext'
import { useMediaQuery } from '@renderer/hooks/useMediaQuery'
import { useMovementModal } from '@renderer/features/lancamentos/MovementModal'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'

export function AppLayout(): ReactNode {
  const { settings, update } = useSettings()
  const openMovement = useMovementModal()
  // Em telas estreitas o menu fica sempre recolhido (apenas ícones).
  const wide = useMediaQuery('(min-width: 1100px)')
  const collapsed = !wide || settings.sidebarCollapsed

  // Atalho Ctrl+N: registrar movimentação em poucos segundos, de qualquer tela.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        openMovement()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openMovement])

  return (
    <div className="flex h-full overflow-hidden">
      <Sidebar
        collapsed={collapsed}
        canToggle={wide}
        onToggle={() => void update({ sidebarCollapsed: !settings.sidebarCollapsed })}
        onNewTransaction={() => openMovement()}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar />
        <main className="flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-7xl px-6 py-6">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
