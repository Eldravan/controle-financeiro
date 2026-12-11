import type { ReactNode } from 'react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { formatDateBR, formatMonthLabel } from '@shared/date'
import type { PatrimonyPoint } from '@shared/schemas/investments'
import { useSettings } from '@renderer/app/SettingsContext'
import { useMoney } from '@renderer/hooks/useMoney'

const compact = new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 })
const shortMonth = (key: string): string => `${formatMonthLabel(key).slice(0, 3).toLowerCase()}/${key.slice(2, 4)}`

/**
 * Evolução do patrimônio líquido: uma única série (sem legenda), linha de 2px com área suave,
 * grade recessiva, cursor vertical e dica com o detalhamento do mês.
 */
export function NetWorthChart({ points }: { points: PatrimonyPoint[] }): ReactNode {
  const { settings } = useSettings()
  const money = useMoney()
  const hidden = settings.hideValues
  const values = points.map((p) => p.netWorthCents)
  const crossesZero = Math.min(...values) < 0 && Math.max(...values) > 0

  if (values.every((v) => v === 0) && points.every((p) => p.assetsCents === 0 && p.liabilitiesCents === 0)) {
    return (
      <div className="flex h-64 items-center justify-center text-center text-sm text-slate-500 dark:text-slate-400">
        A evolução aparece aqui conforme você cadastra contas, investimentos, dívidas e cartões.
      </div>
    )
  }

  return (
    <div className="h-64 text-blue-600 dark:text-blue-400" role="img" aria-label="Gráfico da evolução do patrimônio líquido nos últimos meses">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id="nw-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity={0.18} />
              <stop offset="100%" stopColor="currentColor" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} className="stroke-slate-200 dark:stroke-slate-800" strokeDasharray="" />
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
            tick={hidden ? false : { fontSize: 12, className: 'fill-slate-500 dark:fill-slate-400' }}
            allowDecimals={false}
            tickFormatter={(v: number) => `R$ ${compact.format(v / 100)}`}
            domain={crossesZero ? ['auto', 'auto'] : undefined}
          />
          <Tooltip
            cursor={{ className: 'stroke-slate-400 dark:stroke-slate-500', strokeWidth: 1 }}
            content={({ active, payload }) => {
              const p = active ? (payload?.[0]?.payload as PatrimonyPoint | undefined) : undefined
              if (!p) return null
              return (
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs shadow-md dark:border-slate-700 dark:bg-slate-900">
                  <div className="font-medium text-slate-700 dark:text-slate-200">
                    {formatMonthLabel(p.month)} · {formatDateBR(p.date)}
                  </div>
                  <div className="mt-1 text-sm font-semibold text-slate-900 tabular-nums dark:text-slate-100">{money(p.netWorthCents)}</div>
                  <div className="mt-1 grid grid-cols-[auto_auto] gap-x-3 text-slate-500 tabular-nums dark:text-slate-400">
                    <span>Bens</span>
                    <span className="text-right">{money(p.assetsCents)}</span>
                    <span>Investimentos</span>
                    <span className="text-right">{money(p.investmentsCents)}</span>
                    <span>Dívidas e cartões</span>
                    <span className="text-right">{money(p.liabilitiesCents)}</span>
                  </div>
                </div>
              )
            }}
          />
          <Area
            type="monotone"
            dataKey="netWorthCents"
            stroke="currentColor"
            strokeWidth={2}
            fill="url(#nw-fill)"
            dot={false}
            activeDot={{ r: 4, strokeWidth: 2, className: 'stroke-white dark:stroke-slate-900', fill: 'currentColor' }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
