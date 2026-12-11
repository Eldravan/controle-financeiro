import { useState, type ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChevronDown } from 'lucide-react'
import { formatMonthLabel } from '@shared/date'
import { cn } from '@renderer/lib/cn'
import { useIsDark } from '@renderer/hooks/useIsDark'
import { useMoney } from '@renderer/hooks/useMoney'
import { useSettings } from '@renderer/app/SettingsContext'

/**
 * Paleta categórica validada (ordem fixa, nunca reciclada) para claro e escuro.
 * Usada só para identificar séries; textos ficam nas cores de texto.
 */
const SERIES_LIGHT = ['#257de0', '#f47230', '#00b894'] as const
const SERIES_DARK = ['#338ced', '#e76624', '#00a888'] as const

export function useSeriesColors(): readonly string[] {
  return useIsDark() ? SERIES_DARK : SERIES_LIGHT
}

const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })
export const shortMonth = (key: string): string => `${formatMonthLabel(key).slice(0, 3).toLowerCase()}/${key.slice(2, 4)}`

export interface Series {
  key: string
  label: string
  color: string
}

export function Legend({ series }: { series: Series[] }): ReactNode {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
      {series.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} aria-hidden />
          {s.label}
        </li>
      ))}
    </ul>
  )
}

/** Barras por mês: agrupadas (comparar) ou empilhadas (compor um total). Um único eixo em R$. */
export function MonthBars<T extends { month: string }>({
  data,
  series,
  stacked,
  height = 256,
  label
}: {
  data: T[]
  series: Series[]
  stacked?: boolean
  height?: number
  label: string
}): ReactNode {
  const money = useMoney()
  const dark = useIsDark()
  const { settings } = useSettings()
  const hidden = settings.hideValues
  const surface = dark ? '#0f172a' : '#ffffff'
  const value = (row: T, key: string): number => (row as unknown as Record<string, number>)[key] ?? 0

  return (
    <div style={{ height }} role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} barGap={2} barCategoryGap="22%">
          <CartesianGrid vertical={false} className="stroke-slate-200 dark:stroke-slate-800" />
          <XAxis
            dataKey="month"
            tickFormatter={shortMonth}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 12, className: 'fill-slate-500 dark:fill-slate-400' }}
            interval="preserveStartEnd"
          />
          <YAxis
            width={hidden ? 8 : 84}
            tickLine={false}
            axisLine={false}
            allowDecimals={false}
            tick={hidden ? false : { fontSize: 12, className: 'fill-slate-500 dark:fill-slate-400' }}
            tickFormatter={(v: number) => `R$ ${compact.format(v / 100)}`}
          />
          <Tooltip
            cursor={{ className: 'fill-slate-100 dark:fill-slate-800/60', strokeWidth: 0 }}
            content={({ active, payload }) => {
              const row = active ? (payload?.[0]?.payload as T | undefined) : undefined
              if (!row) return null
              const total = series.reduce((s, x) => s + value(row, x.key), 0)
              return (
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-md dark:border-slate-700 dark:bg-slate-900">
                  <div className="mb-1 font-medium text-slate-700 dark:text-slate-200">{formatMonthLabel(row.month)}</div>
                  <div className="grid grid-cols-[auto_auto_auto] items-center gap-x-2 gap-y-0.5 tabular-nums">
                    {series.map((s) => (
                      <SeriesLine key={s.key} color={s.color} label={s.label} value={money(value(row, s.key))} />
                    ))}
                    {stacked && series.length > 1 && <SeriesLine label="Total" value={money(total)} strong />}
                  </div>
                </div>
              )
            }}
          />
          {series.map((s, i) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.label}
              fill={s.color}
              stackId={stacked ? 'a' : undefined}
              maxBarSize={stacked ? 40 : 22}
              radius={!stacked || i === series.length - 1 ? [4, 4, 0, 0] : 0}
              stroke={stacked ? surface : undefined}
              strokeWidth={stacked ? 1 : 0}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

function SeriesLine({ color, label, value, strong }: { color?: string; label: string; value: string; strong?: boolean }): ReactNode {
  return (
    <>
      <span className="h-2 w-2 rounded-sm" style={{ background: color ?? 'transparent' }} aria-hidden />
      <span className={strong ? 'font-medium text-slate-700 dark:text-slate-200' : 'text-slate-500 dark:text-slate-400'}>{label}</span>
      <span className={cn('text-right', strong ? 'font-semibold text-slate-900 dark:text-slate-100' : 'text-slate-700 dark:text-slate-200')}>{value}</span>
    </>
  )
}

export interface RankedItem {
  key: string | number
  label: ReactNode
  totalCents: number
  percent: number
  /** Partes que compõem o total (barras segmentadas). */
  segments?: Array<{ key: string; cents: number; color: string; label: string }>
}

/** Lista ordenada com barra horizontal proporcional ao maior valor (um só tom, ou segmentos com legenda). */
export function RankedBars({ items, color, empty }: { items: RankedItem[]; color?: string; empty: string }): ReactNode {
  const money = useMoney()
  const dark = useIsDark()
  if (items.length === 0) return <p className="text-sm text-slate-500 dark:text-slate-400">{empty}</p>
  const max = Math.max(...items.map((i) => i.totalCents))
  const base = color ?? (dark ? SERIES_DARK[0] : SERIES_LIGHT[0])
  return (
    <ul className="space-y-2.5">
      {items.map((it) => (
        <li key={it.key} title={it.segments?.filter((s) => s.cents > 0).map((s) => `${s.label}: ${money(s.cents)}`).join(' · ')}>
          <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">{it.label}</span>
            <span className="shrink-0 tabular-nums">
              <span className="font-medium">{money(it.totalCents)}</span>
              <span className="ml-1.5 text-xs text-slate-500 dark:text-slate-400">{it.percent.toFixed(0)}%</span>
            </span>
          </div>
          <div className="flex h-2 gap-0.5" style={{ width: `${Math.max(1.5, (it.totalCents * 100) / max)}%` }}>
            {(it.segments ?? [{ key: 'total', cents: it.totalCents, color: base, label: '' }])
              .filter((s) => s.cents > 0)
              .map((s) => (
                <div key={s.key} className="h-full first:rounded-l last:rounded-r" style={{ flexGrow: s.cents, background: s.color }} />
              ))}
          </div>
        </li>
      ))}
    </ul>
  )
}

/** Alternância "Ver em tabela" para cada gráfico. */
export function TableToggle({ children }: { children: ReactNode }): ReactNode {
  const [open, setOpen] = useState(false)
  return (
    <div className="border-t border-slate-100 px-5 py-2.5 dark:border-slate-800">
      <button
        type="button"
        className="flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <ChevronDown className={cn('h-3.5 w-3.5 transition-transform', open && 'rotate-180')} />
        {open ? 'Ocultar tabela' : 'Ver em tabela'}
      </button>
      {open && <div className="mt-2 overflow-x-auto">{children}</div>}
    </div>
  )
}

export function MonthTable<T extends { month: string }>({ data, columns }: { data: T[]; columns: Array<{ key: string; label: string; strong?: boolean }> }): ReactNode {
  const money = useMoney()
  return (
    <table className="w-full text-xs tabular-nums">
      <thead className="text-left text-slate-500 dark:text-slate-400">
        <tr>
          <th className="py-1 pr-3 font-medium">Mês</th>
          {columns.map((c) => (
            <th key={c.key} className="py-1 pl-3 text-right font-medium">
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {data.map((row) => (
          <tr key={row.month} className="border-t border-slate-100 dark:border-slate-800">
            <td className="py-1 pr-3">{formatMonthLabel(row.month)}</td>
            {columns.map((c) => (
              <td key={c.key} className={cn('py-1 pl-3 text-right', c.strong && 'font-medium')}>
                {money((row as unknown as Record<string, number>)[c.key] ?? 0)}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
