import { useCallback, useEffect, useRef, useState } from 'react'
import { type Resource, useResource } from '../../api/use-resource.js'

type Loader<T> = (signal: AbortSignal) => Promise<T>

export function useReloadable<T>(
  create: () => Loader<T>,
  refreshMs?: number,
): { resource: Resource<T>; reload: () => void } {
  const latest = useRef(create)
  latest.current = create
  const [load, setLoad] = useState(create)
  const reload = useCallback(
    () =>
      setLoad(() => {
        const fresh = latest.current()
        return (signal: AbortSignal) => fresh(signal)
      }),
    [],
  )
  useEffect(() => {
    if (!refreshMs) return
    const timer = setInterval(reload, refreshMs)
    return () => clearInterval(timer)
  }, [refreshMs, reload])
  return { resource: useResource(load), reload }
}
