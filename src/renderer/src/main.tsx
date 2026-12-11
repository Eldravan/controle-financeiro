import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { DEFAULT_SETTINGS, type Settings } from '@shared/schemas/settings'
import { call } from '@renderer/lib/api'
import { SettingsProvider } from '@renderer/app/SettingsContext'
import { App } from '@renderer/app/App'
import { ErrorBoundary } from '@renderer/app/ErrorBoundary'
import './styles.css'

async function bootstrap(): Promise<void> {
  let initial: Settings = DEFAULT_SETTINGS
  try {
    initial = await call('settings:get')
  } catch (err) {
    console.error('Falha ao carregar configurações:', err)
  }

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <ErrorBoundary>
        <SettingsProvider initial={initial}>
          <App />
        </SettingsProvider>
      </ErrorBoundary>
    </StrictMode>
  )
}

void bootstrap()
