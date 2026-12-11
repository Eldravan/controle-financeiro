import { useMemo, useState, type ReactNode } from 'react'
import { ArrowDownCircle, ArrowUpCircle, BarChart3, PiggyBank, Scale } from 'lucide-react'
import { addMonths, financialMonthOf, formatDateBR, formatMonthLabel, todayIso } from '@shared/date'
import { REPORT_MAX_MONTHS, type Report } from '@shared/schemas/planning'
import { call } from '@renderer/lib/api'
import { useData } from '@renderer/lib/data'
import { useMoney } from '@renderer/hooks/useMoney'
import { useSettings } from '@renderer/app/SettingsContext'
import { Card, CardHeader } from '@renderer/components/ui/Card'
import { SegmentedControl } from '@renderer/components/ui/Controls'
import { Select } from '@renderer/components/ui/Form'
import { EmptyState, ErrorBox, StatCard } from '@renderer/components/ui/Misc'
import { NetWorthChart } from '@renderer/features/investimentos/NetWorthChart'
import { Legend, MonthBars, MonthTable, RankedBars, TableToggle, useSeriesColors, type Series } from './charts'

type Preset = '3' | '6' | '12' | 'ano' | 'anterior' | 'personalizado'

const PRESETS = [
  { value: '3', label: '3 meses' },
  { value: '6', label: '6 meses' },
  { value: '12', label: '12 meses' },
  { value: 'ano', label: 'Este ano' },
  { value: 'anterior', label: 'Ano passado' },
  { value: 'personalizado', label: 'Personalizado' }
] as const

export function ReportsPage(): ReactNode {
  const { settings } = useSettings()
  const current = financialMonthOf(todayIso(), settings.monthStartDay)
  const [preset, setPreset] = useState<Preset>('6')
  const [custom, setCustom] = useState({ start: addMonths(current, -5), end: current })

  const range = useMemo(() => {
    const year = current.slice(0, 4)
    switch (preset) {
      case 'ano':
        return { startMonth: `${year}-01`, endMonth: current }
      case 'anterior':
        return { startMonth: `${Number(year) - 1}-01`, endMonth: `${Number(year) - 1}-12` }
      case 'personalizado':
        return { startMonth: custom.start, endMonth: custom.end }
      default:
        return { startMonth: addMonths(current, -(Number(preset) - 1)), endMonth: current }
    }
  }, [preset, custom, current])

  const monthOptions = useMemo(() => Array.from({ length: 61 }, (_, i) => addMonths(current, 12 - i)), [current])
  const { data: report, error } = useData(() => call('reports:get', range), [range.startMonth, range.endMonth])

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl label="Período do relatório" value={preset} options={PRESETS} onChange={setPreset} />
        {preset === 'personalizado' && (
          <div className="flex items-center gap-2 text-sm">
            <Select aria-label="Mês inicial" value={custom.start} onChange={(e) => setCustom((c) => ({ ...c, start: e.target.value }))} className="w-52">
              {monthOptions.map((m) => (
                <option key={m} value={m}>
                  {formatMonthLabel(m)}
                </option>
              ))}
            </Select>
            <span className="text-slate-500">até</span>
            <Select aria-label="Mês final" value={custom.end} onChange={(e) => setCustom((c) => ({ ...c, end: e.target.value }))} className="w-52">
              {monthOptions.map((m) => (
                <option key={m} value={m}>
                  {formatMonthLabel(m)}
                </option>
              ))}
            </Select>
          </div>
        )}
        {report && (
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {formatDateBR(report.start)} a {formatDateBR(report.end)} · máximo de {REPORT_MAX_MONTHS} meses
          </span>
        )}
      </div>
      {error ? <ErrorBox message={error} /> : report ? <ReportBody r={report} /> : null}
    </div>
  )
}

function ReportBody({ r }: { r: Report }): ReactNode {
  const money = useMoney()
  const [c1, c2, c3] = useSeriesColors() as [string, string, string]
  const t = r.totals
  const n = r.months.length
  const empty = t.incomeCents === 0 && t.expenseCents === 0 && t.benefitExpenseCents === 0 && r.netWorth.every((p) => p.netWorthCents === 0)
  if (empty) {
    return (
      <Card>
        <EmptyState
          icon={<BarChart3 className="h-5 w-5" />}
          title="Nada para mostrar neste período"
          description="Os relatórios são montados a partir das suas receitas, despesas, cartões e contas. Escolha outro período ou faça lançamentos."
        />
      </Card>
    )
  }

  const incomeExpense: Series[] = [
    { key: 'incomeCents', label: 'Receitas', color: c1 },
    { key: 'expenseCents', label: 'Despesas', color: c2 }
  ]
  const method: Series[] = [
    { key: 'cashExpenseCents', label: 'Dinheiro e conta', color: c1 },
    { key: 'cardExpenseCents', label: 'Cartão de crédito', color: c2 },
    { key: 'benefitExpenseCents', label: 'VA/VR', color: c3 }
  ]
  const benefit: Series[] = [
    { key: 'benefitCreditCents', label: 'Créditos recebidos', color: c1 },
    { key: 'benefitExpenseCents', label: 'Consumo', color: c2 }
  ]
  const savingsRate = t.incomeCents > 0 ? (t.balanceCents * 100) / t.incomeCents : null
  const hasBenefit = t.benefitCreditCents > 0 || t.benefitExpenseCents > 0

  return (
    <>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <StatCard label="Receitas" value={money(t.incomeCents)} tone="positive" icon={<ArrowUpCircle className="h-4 w-4" />} hint={`Média de ${money(Math.round(t.incomeCents / n))}/mês`} />
        <StatCard
          label="Despesas"
          value={money(t.expenseCents)}
          tone="negative"
          icon={<ArrowDownCircle className="h-4 w-4" />}
          hint={`Média de ${money(Math.round(t.expenseCents / n))}/mês`}
        />
        <StatCard
          label="Saldo do período"
          value={money(t.balanceCents)}
          tone={t.balanceCents > 0 ? 'positive' : t.balanceCents < 0 ? 'negative' : 'neutral'}
          icon={<Scale className="h-4 w-4" />}
          hint={t.debtPaymentCents > 0 ? `Após ${money(t.debtPaymentCents)} em dívidas` : 'Receitas − despesas'}
        />
        <StatCard
          label="Taxa de economia"
          value={savingsRate == null ? '—' : `${savingsRate.toFixed(1).replace('.', ',')}%`}
          tone={savingsRate == null ? 'neutral' : savingsRate >= 0 ? 'positive' : 'negative'}
          icon={<PiggyBank className="h-4 w-4" />}
          hint="Saldo sobre as receitas"
        />
        <StatCard
          label="Investido (líquido)"
          value={money(t.investedCents - t.redeemedCents)}
          tone="info"
          icon={<PiggyBank className="h-4 w-4" />}
          hint="Aplicações − resgates"
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="Receitas × despesas por mês" description="Despesas incluem as parcelas de cartão de cada mês." action={<Legend series={incomeExpense} />} />
          <div className="px-3 pb-3">
            <MonthBars data={r.months} series={incomeExpense} label="Receitas e despesas por mês" />
          </div>
          <TableToggle>
            <MonthTable
              data={r.months}
              columns={[
                { key: 'incomeCents', label: 'Receitas' },
                { key: 'expenseCents', label: 'Despesas' },
                { key: 'debtPaymentCents', label: 'Dívidas' },
                { key: 'balanceCents', label: 'Saldo', strong: true }
              ]}
            />
          </TableToggle>
        </Card>

        <Card>
          <CardHeader title="Gastos por forma de pagamento" description="VA/VR aparece aqui, mas não entra no total de despesas." action={<Legend series={method} />} />
          <div className="px-3 pb-3">
            <MonthBars data={r.months} series={method} stacked label="Gastos por forma de pagamento em cada mês" />
          </div>
          <TableToggle>
            <MonthTable
              data={r.months}
              columns={[
                { key: 'cashExpenseCents', label: 'Dinheiro e conta' },
                { key: 'cardExpenseCents', label: 'Cartão' },
                { key: 'benefitExpenseCents', label: 'VA/VR' }
              ]}
            />
          </TableToggle>
        </Card>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Card>
          <CardHeader title="Gastos por categoria" description="Total do período, separado por forma de pagamento." action={<Legend series={method} />} />
          <div className="px-5 pb-5">
            <RankedBars
              empty="Nenhum gasto no período."
              items={r.expenseCategories.map((c) => ({
                key: c.categoryId,
                label: c.name,
                totalCents: c.totalCents,
                percent: c.percent,
                segments: [
                  { key: 'conv', cents: c.conventionalCents, color: c1, label: 'Dinheiro e conta' },
                  { key: 'card', cents: c.cardCents, color: c2, label: 'Cartão' },
                  { key: 'ben', cents: c.benefitCents, color: c3, label: 'VA/VR' }
                ]
              }))}
            />
          </div>
          <TableToggle>
            <table className="w-full text-xs tabular-nums">
              <thead className="text-left text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-1 font-medium">Categoria</th>
                  <th className="py-1 text-right font-medium">Dinheiro</th>
                  <th className="py-1 text-right font-medium">Cartão</th>
                  <th className="py-1 text-right font-medium">VA/VR</th>
                  <th className="py-1 text-right font-medium">Total</th>
                  <th className="py-1 text-right font-medium">%</th>
                </tr>
              </thead>
              <tbody>
                {r.expenseCategories.map((c) => (
                  <tr key={c.categoryId} className="border-t border-slate-100 dark:border-slate-800">
                    <td className="py-1">{c.name}</td>
                    <td className="py-1 text-right">{money(c.conventionalCents)}</td>
                    <td className="py-1 text-right">{money(c.cardCents)}</td>
                    <td className="py-1 text-right">{money(c.benefitCents)}</td>
                    <td className="py-1 text-right font-medium">{money(c.totalCents)}</td>
                    <td className="py-1 text-right">{c.percent.toFixed(1).replace('.', ',')}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableToggle>
        </Card>

        <div className="space-y-5">
          <Card>
            <CardHeader title="Receitas por categoria" />
            <div className="px-5 pb-5">
              <RankedBars
                empty="Nenhuma receita no período."
                items={r.incomeCategories.map((c) => ({ key: c.categoryId, label: c.name, totalCents: c.totalCents, percent: c.percent }))}
              />
            </div>
          </Card>
          <Card>
            <CardHeader title="Cartões de crédito" description="Parcelas cobradas nas faturas do período." />
            <div className="px-5 pb-5">
              <RankedBars
                empty="Nenhum gasto no cartão no período."
                items={r.cards.map((c) => ({ key: c.cardId, label: c.name, totalCents: c.totalCents, percent: c.percent }))}
              />
            </div>
          </Card>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        {hasBenefit && (
          <Card>
            <CardHeader title="Vale-alimentação e refeição" description="Créditos recebidos e consumo em cada mês." action={<Legend series={benefit} />} />
            <div className="px-3 pb-3">
              <MonthBars data={r.months} series={benefit} label="Créditos e consumo de VA/VR por mês" />
            </div>
            <TableToggle>
              <MonthTable
                data={r.months}
                columns={[
                  { key: 'benefitCreditCents', label: 'Créditos' },
                  { key: 'benefitExpenseCents', label: 'Consumo' }
                ]}
              />
            </TableToggle>
          </Card>
        )}
        <Card className={hasBenefit ? undefined : 'xl:col-span-2'}>
          <CardHeader title="Evolução do patrimônio líquido" description="No fim de cada mês do período." />
          <div className="px-3 pb-3">
            <NetWorthChart points={r.netWorth} />
          </div>
          <TableToggle>
            <MonthTable
              data={r.netWorth}
              columns={[
                { key: 'assetsCents', label: 'Bens' },
                { key: 'liabilitiesCents', label: 'Dívidas e cartões' },
                { key: 'netWorthCents', label: 'Patrimônio líquido', strong: true }
              ]}
            />
          </TableToggle>
        </Card>
      </div>
    </>
  )
}
