import { useCallback, useEffect, useState } from 'react'

export type Resource<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T; refreshing?: boolean }
  | { status: 'error'; error: unknown; retry?: () => void }

export function startLoading<T>(current: Resource<T>): Resource<T> {
  return current.status === 'ready'
    ? { status: 'ready', data: current.data, refreshing: true }
    : { status: 'loading' }
}

const changed = 'colmeia:changed'

export function announceChange(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(changed))
}

export function useResource<T>(
  load: (signal: AbortSignal) => Promise<T>,
  options: { live?: boolean } = {},
): Resource<T> {
  const [resource, setResource] = useState<Resource<T>>({ status: 'loading' })
  const [round, setRound] = useState(0)
  const retry = useCallback(() => setRound((current) => current + 1), [])
  const live = options.live === true
  useEffect(() => {
    if (!live) return
    window.addEventListener(changed, retry)
    return () => window.removeEventListener(changed, retry)
  }, [live, retry])
  useEffect(() => {
    void round
    const controller = new AbortController()
    setResource(startLoading)
    load(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setResource({ status: 'ready', data })
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setResource({ status: 'error', error, retry })
      },
    )
    return () => controller.abort()
  }, [load, round, retry])
  return resource
}
