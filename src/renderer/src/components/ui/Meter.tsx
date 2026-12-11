import type { ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, OctagonAlert } from 'lucide-react'
import type { BudgetState } from '@shared/schemas/planning'
import { cn } from '@renderer/lib/cn'

const fill: Record<BudgetState, string> = {
  ok: 'bg-emerald-600 dark:bg-emerald-500',
  alerta: 'bg-amber-500 dark:bg-amber-400',
  estourado: 'bg-red-600 dark:bg-red-500'
}

/**
 * Barra de consumo de um limite ou meta. A cor de estado sempre vem acompanhada
 * de ícone e texto (StateLabel); o marcador opcional indica o ritmo esperado.
 */
export function Meter({
  value,
  max,
  state,
  marker,
  label,
  tone
}: {
  value: number
  max: number
  state?: BudgetState | null
  /** Fração 0–1 onde desenhar o marcador (ex.: parte do mês já passada). */
  marker?: number
  label: string
  /** Para metas (quanto mais, melhor) use "goal". */
  tone?: 'goal'
}): ReactNode {
  const ratio = max > 0 ? Math.min(1, value / max) : value > 0 ? 1 : 0
  const color = tone === 'goal' ? (ratio >= 1 ? fill.ok : 'bg-blue-600 dark:bg-blue-400') : fill[state ?? 'ok']
  return (
    <div
      className="relative h-2 rounded-full bg-slate-100 dark:bg-slate-800"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={Math.max(0, value)}
    >
      <div className={cn('h-full rounded-full transition-[width]', color)} style={{ width: `${Math.max(value > 0 ? 2 : 0, ratio * 100)}%` }} />
      {marker !== undefined && marker > 0 && marker < 1 && (
        <div
          className="absolute -top-1 h-4 w-0.5 rounded-full bg-slate-500 dark:bg-slate-300"
          style={{ left: `${marker * 100}%` }}
          title="Ritmo esperado até hoje"
          aria-hidden
        />
      )}
    </div>
  )
}

const stateText: Record<BudgetState, { label: string; className: string; icon: typeof CheckCircle2 }> = {
  ok: { label: 'Dentro do limite', className: 'text-emerald-700 dark:text-emerald-400', icon: CheckCircle2 },
  alerta: { label: 'Perto do limite', className: 'text-amber-700 dark:text-amber-400', icon: AlertTriangle },
  estourado: { label: 'Limite ultrapassado', className: 'text-red-700 dark:text-red-400', icon: OctagonAlert }
}

export function StateLabel({ state, compact }: { state: BudgetState; compact?: boolean }): ReactNode {
  const s = stateText[state]
  const Icon = s.icon
  return (
    <span className={cn('inline-flex items-center gap-1 text-xs font-medium', s.className)}>
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {compact && state === 'ok' ? null : s.label}
      {compact && state === 'ok' && <span className="sr-only">{s.label}</span>}
    </span>
  )
}
