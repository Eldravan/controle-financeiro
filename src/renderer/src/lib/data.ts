import { useCallback, useEffect, useRef, useState } from 'react'

const EVENT = 'cf:data-changed'

/** Avisa todas as telas abertas que os dados mudaram (após criar/editar/excluir). */
export function notifyDataChanged(): void {
  window.dispatchEvent(new Event(EVENT))
}

interface DataState<T> {
  data: T | undefined
  error: string | null
  loading: boolean
  reload: () => void
}

/**
 * Carrega dados do processo principal e recarrega automaticamente
 * quando as dependências mudam ou quando qualquer dado é alterado.
 */
export function useData<T>(loader: () => Promise<T>, deps: readonly unknown[]): DataState<T> {
  const [data, setData] = useState<T>()
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const loaderRef = useRef(loader)
  loaderRef.current = loader
  const seq = useRef(0)

  const reload = useCallback(() => {
    const current = ++seq.current
    setLoading(true)
    loaderRef.current().then(
      (d) => {
        if (current !== seq.current) return
        setData(d)
        setError(null)
        setLoading(false)
      },
      (e: Error) => {
        if (current !== seq.current) return
        setError(e.message)
        setLoading(false)
      }
    )
  }, [])

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(reload, deps)

  useEffect(() => {
    window.addEventListener(EVENT, reload)
    return () => window.removeEventListener(EVENT, reload)
  }, [reload])

  return { data, error, loading, reload }
}
