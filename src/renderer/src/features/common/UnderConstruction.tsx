import type { ReactNode } from 'react'
import { Construction } from 'lucide-react'
import type { NavItem } from '@renderer/app/navigation'
import { Card } from '@renderer/components/ui/Card'

/** Tela exibida para módulos que ainda serão entregues em fases futuras. Sem dados fictícios. */
export function UnderConstruction({ item }: { item: NavItem }): ReactNode {
  const Icon = item.icon
  return (
    <Card className="flex flex-col items-center px-6 py-16 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300">
        <Icon className="h-7 w-7" />
      </div>
      <h2 className="mt-4 text-lg font-semibold">{item.label}</h2>
      <p className="mt-1 max-w-md text-sm text-slate-500 dark:text-slate-400">{item.description}</p>
      <span className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-1 text-xs font-medium text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
        <Construction className="h-3.5 w-3.5" />
        Em construção · entregue na Fase {item.phase}
      </span>
    </Card>
  )
}
