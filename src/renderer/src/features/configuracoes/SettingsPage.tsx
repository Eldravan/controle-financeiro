import { useEffect, useState, type ReactNode } from 'react'
import { HardDrive, Monitor, Moon, ShieldCheck, Sun } from 'lucide-react'
import type { AppInfo } from '@shared/ipc'
import type { SettingsUpdate, Theme } from '@shared/schemas/settings'
import { financialPeriod, formatDateBR, formatMonthLabel, monthKeyOf, todayIso } from '@shared/date'
import { formatBRL } from '@shared/money'
import { useSettings } from '@renderer/app/SettingsContext'
import { call } from '@renderer/lib/api'
import { Card, CardHeader } from '@renderer/components/ui/Card'
import { SegmentedControl, SettingRow, Switch, selectClass } from '@renderer/components/ui/Controls'
import { ClearDataRow } from './ClearDataRow'
import { SpreadsheetSection } from './SpreadsheetSection'
import { StatementSection } from './StatementSection'
import { ProfileSection } from './ProfileSection'

const THEME_OPTIONS = [
  { value: 'claro', label: 'Claro', icon: <Sun className="h-4 w-4" /> },
  { value: 'escuro', label: 'Escuro', icon: <Moon className="h-4 w-4" /> },
  { value: 'sistema', label: 'Sistema', icon: <Monitor className="h-4 w-4" /> }
] as const satisfies ReadonlyArray<{ value: Theme; label: string; icon: ReactNode }>

const DAYS = Array.from({ length: 28 }, (_, i) => i + 1)

export function SettingsPage(): ReactNode {
  const { settings, update } = useSettings()
  const [info, setInfo] = useState<AppInfo | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    call('app:info').then(setInfo, (e: Error) => setError(e.message))
  }, [])

  const save = (changes: SettingsUpdate): void => {
    setError(null)
    update(changes).catch((e: Error) => setError(e.message))
  }

  const today = todayIso()
  const period = financialPeriod(monthKeyOf(today), settings.monthStartDay)

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">
          {error}
        </div>
      )}

      <ProfileSection />

      <Card>
        <CardHeader title="Aparência" description="Escolha como o aplicativo deve ser exibido." />
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          <SettingRow title="Tema" description="“Sistema” acompanha o tema do Windows.">
            <SegmentedControl label="Tema" value={settings.theme} options={THEME_OPTIONS} onChange={(theme) => save({ theme })} />
          </SettingRow>
          <SettingRow title="Menu lateral recolhido" description="Mostra apenas os ícones no menu (telas largas).">
            <Switch label="Menu lateral recolhido" checked={settings.sidebarCollapsed} onChange={(v) => save({ sidebarCollapsed: v })} />
          </SettingRow>
          <SettingRow
            title="Ocultar valores"
            description="Substitui os valores monetários por ••••• — útil ao compartilhar a tela."
          >
            <Switch label="Ocultar valores" checked={settings.hideValues} onChange={(v) => save({ hideValues: v })} />
          </SettingRow>
        </div>
      </Card>

      <Card>
        <CardHeader title="Planejamento" description="Define o período usado no orçamento e nos indicadores mensais." />
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          <SettingRow
            title="Primeiro dia do mês financeiro"
            description={
              <>
                {formatMonthLabel(monthKeyOf(today))}: de{' '}
                <strong className="font-medium text-slate-700 dark:text-slate-200">{formatDateBR(period.start)}</strong> a{' '}
                <strong className="font-medium text-slate-700 dark:text-slate-200">{formatDateBR(period.end)}</strong>
              </>
            }
          >
            <select
              aria-label="Primeiro dia do mês financeiro"
              className={selectClass}
              value={settings.monthStartDay}
              onChange={(e) => save({ monthStartDay: Number(e.target.value) })}
            >
              {DAYS.map((d) => (
                <option key={d} value={d}>
                  Dia {d}
                </option>
              ))}
            </select>
          </SettingRow>
        </div>
      </Card>

      <Card>
        <CardHeader title="Regional" description="Padrões fixos do aplicativo." />
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          <SettingRow title="Moeda" description={`Exemplo: ${formatBRL(123456)}`}>
            <span className="text-sm font-medium">Real brasileiro (R$)</span>
          </SettingRow>
          <SettingRow title="Formato de data" description={`Hoje: ${formatDateBR(today)}`}>
            <span className="text-sm font-medium">DD/MM/AAAA</span>
          </SettingRow>
        </div>
      </Card>

      <StatementSection />

      <SpreadsheetSection />

      <Card>
        <CardHeader title="Privacidade e dados" />
        <div className="space-y-3 px-5 py-4 text-sm">
          <p className="flex items-start gap-2 text-slate-600 dark:text-slate-300">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-receita" />
            Funciona 100% offline. Nenhum dado é enviado para a internet, não há conta, telemetria nem sincronização.
          </p>
          {info && (
            <p className="flex items-start gap-2 text-slate-600 dark:text-slate-300">
              <HardDrive className="mt-0.5 h-4 w-4 shrink-0 text-info" />
              <span>
                Banco de dados local: <code data-selectable className="break-all font-mono text-xs">{info.databasePath}</code>
              </span>
            </p>
          )}
          {info && (
            <p className="text-xs text-slate-400">
              Versão {info.version} · esquema do banco v{info.schemaVersion}
            </p>
          )}
        </div>
        <div className="border-t border-slate-100 dark:border-slate-800">
          <ClearDataRow />
        </div>
      </Card>
    </div>
  )
}
