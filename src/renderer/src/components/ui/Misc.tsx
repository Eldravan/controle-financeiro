import type { ReactNode } from 'react'
import { Check, ChevronLeft, ChevronRight } from 'lucide-react'
import { COLOR_PALETTE } from '@shared/domain'
import { addMonths, formatDateBR, formatMonthLabel, type MonthKey } from '@shared/date'
import { cn } from '@renderer/lib/cn'
import { IconButton } from './Button'

export function ColorPicker({ value, onChange }: { value: string; onChange: (c: string) => void }): ReactNode {
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Cor">
      {COLOR_PALETTE.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value === c}
          aria-label={c}
          onClick={() => onChange(c)}
          className="flex h-7 w-7 items-center justify-center rounded-full ring-offset-2 ring-offset-white transition-transform hover:scale-110 dark:ring-offset-slate-900"
          style={{ backgroundColor: c, boxShadow: value === c ? `0 0 0 2px ${c}` : undefined }}
        >
          {value === c && <Check className="h-3.5 w-3.5 text-white" />}
        </button>
      ))}
    </div>
  )
}

export type Tone = 'green' | 'red' | 'blue' | 'amber' | 'violet' | 'slate'
const tones: Record<Tone, string> = {
  green: 'bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-300',
  red: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300',
  blue: 'bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300',
  amber: 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300',
  violet: 'bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300',
  slate: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
}

export function Badge({ tone = 'slate', children }: { tone?: Tone; children: ReactNode }): ReactNode {
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', tones[tone])}>
      {children}
    </span>
  )
}

export function EmptyState({ icon, title, description, action }: { icon: ReactNode; title: string; description?: string; action?: ReactNode }): ReactNode {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
        {icon}
      </div>
      <h3 className="mt-3 text-sm font-semibold">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-slate-500 dark:text-slate-400">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

type StatTone = 'neutral' | 'positive' | 'negative' | 'info' | 'benefit'
const statTones: Record<StatTone, string> = {
  neutral: 'text-slate-900 dark:text-slate-100',
  positive: 'text-receita',
  negative: 'text-despesa',
  info: 'text-info',
  benefit: 'text-beneficio'
}

export function StatCard({
  label,
  value,
  tone = 'neutral',
  icon,
  hint
}: {
  label: string
  value: string
  tone?: StatTone
  icon?: ReactNode
  hint?: ReactNode
}): ReactNode {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-slate-500 dark:text-slate-400">{label}</span>
        {icon && <span className="text-slate-400">{icon}</span>}
      </div>
      <div className={cn('mt-1.5 text-xl font-semibold tabular-nums', statTones[tone])}>{value}</div>
      {hint && <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{hint}</div>}
    </div>
  )
}

export function MonthNavigator({
  month,
  onChange,
  period
}: {
  month: MonthKey
  onChange: (m: MonthKey) => void
  period?: { start: string; end: string }
}): ReactNode {
  return (
    <div className="flex items-center gap-1">
      <IconButton label="Mês anterior" onClick={() => onChange(addMonths(month, -1))}>
        <ChevronLeft className="h-4 w-4" />
      </IconButton>
      <div className="min-w-44 text-center">
        <div className="text-sm font-semibold">{formatMonthLabel(month)}</div>
        {period && !period.start.endsWith('-01') && (
          <div className="text-xs text-slate-500">
            {formatDateBR(period.start)} a {formatDateBR(period.end)}
          </div>
        )}
      </div>
      <IconButton label="Próximo mês" onClick={() => onChange(addMonths(month, 1))}>
        <ChevronRight className="h-4 w-4" />
      </IconButton>
    </div>
  )
}

export function ErrorBox({ message }: { message: string }): ReactNode {
  return (
    <div role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">
      {message}
    </div>
  )
}
