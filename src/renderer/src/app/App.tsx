import type { ReactNode } from 'react'
import { HashRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout } from '@renderer/components/layout/AppLayout'
import { UnderConstruction } from '@renderer/features/common/UnderConstruction'
import { SettingsPage } from '@renderer/features/configuracoes/SettingsPage'
import { ToastProvider } from '@renderer/components/ui/Toast'
import { ConfirmProvider } from '@renderer/components/ui/ConfirmDialog'
import { MovementModalProvider } from '@renderer/features/lancamentos/MovementModal'
import { AccountsPage } from '@renderer/features/contas/AccountsPage'
import { TransactionsPage } from '@renderer/features/lancamentos/TransactionsPage'
import { CategoriesPage } from '@renderer/features/categorias/CategoriesPage'
import { CardsPage } from '@renderer/features/cartoes/CardsPage'
import { DebtsPage } from '@renderer/features/dividas/DebtsPage'
import { InvestmentsPage } from '@renderer/features/investimentos/InvestmentsPage'
import { PlanningPage } from '@renderer/features/planejamento/PlanningPage'
import { DashboardPage } from '@renderer/features/dashboard/DashboardPage'
import { ReportsPage } from '@renderer/features/relatorios/ReportsPage'
import { NAV_ITEMS } from './navigation'

/** Telas já implementadas; as demais exibem o aviso da fase em que serão entregues. */
const PAGES: Record<string, () => ReactNode> = {
  '/': DashboardPage,
  '/contas': AccountsPage,
  '/lancamentos': TransactionsPage,
  '/categorias': CategoriesPage,
  '/cartoes': CardsPage,
  '/dividas': DebtsPage,
  '/investimentos': InvestmentsPage,
  '/planejamento': PlanningPage,
  '/relatorios': ReportsPage,
  '/configuracoes': SettingsPage
}

export function App(): ReactNode {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <MovementModalProvider>
          <Router />
        </MovementModalProvider>
      </ConfirmProvider>
    </ToastProvider>
  )
}

function Router(): ReactNode {
  return (
    <HashRouter>
      <Routes>
        <Route element={<AppLayout />}>
          {NAV_ITEMS.map((item) => {
            const Page = PAGES[item.path]
            const element = Page ? <Page /> : <UnderConstruction item={item} />
            return item.path === '/' ? (
              <Route key={item.path} index element={element} />
            ) : (
              <Route key={item.path} path={item.path.slice(1)} element={element} />
            )
          })}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  )
}
