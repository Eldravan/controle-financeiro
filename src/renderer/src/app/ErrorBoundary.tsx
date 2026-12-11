import { Component, type ErrorInfo, type ReactNode } from 'react'

interface State {
  error: Error | null
}

/** Evita tela em branco: mostra a falha e permite recarregar a interface. Os dados ficam intactos no banco. */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Erro na interface:', error, info.componentStack)
  }

  override render(): ReactNode {
    if (!this.state.error) return this.props.children
    return (
      <div className="flex h-full items-center justify-center p-6">
        <div className="max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h1 className="text-lg font-semibold">Algo deu errado na tela</h1>
          <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
            Seus dados estão seguros no banco local. Recarregue a interface para continuar.
          </p>
          <pre className="mt-3 max-h-32 overflow-auto rounded bg-slate-100 p-2 text-left text-xs dark:bg-slate-800">{this.state.error.message}</pre>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 h-10 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700"
          >
            Recarregar
          </button>
        </div>
      </div>
    )
  }
}
