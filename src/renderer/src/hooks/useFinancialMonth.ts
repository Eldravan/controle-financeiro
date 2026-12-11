import { useMemo, useState } from 'react'
import { financialMonthOf, financialPeriod, todayIso, type MonthKey } from '@shared/date'
import { useSettings } from '@renderer/app/SettingsContext'

/** Mês financeiro selecionado (respeita o "primeiro dia do mês" configurado). */
export function useFinancialMonth(): {
  month: MonthKey
  setMonth: (m: MonthKey) => void
  period: { start: string; end: string }
} {
  const { settings } = useSettings()
  const [month, setMonth] = useState(() => financialMonthOf(todayIso(), settings.monthStartDay))
  const period = useMemo(() => financialPeriod(month, settings.monthStartDay), [month, settings.monthStartDay])
  return { month, setMonth, period }
}
