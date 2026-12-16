import { useEffect, useState } from 'react'

export type Resource<T> =
  | { status: 'loading' }
  | { status: 'ready'; data: T; refreshing?: boolean }
  | { status: 'error'; error: unknown }

export function startLoading<T>(current: Resource<T>): Resource<T> {
  return current.status === 'ready'
    ? { status: 'ready', data: current.data, refreshing: true }
    : { status: 'loading' }
}

export function useResource<T>(load: (signal: AbortSignal) => Promise<T>): Resource<T> {
  const [resource, setResource] = useState<Resource<T>>({ status: 'loading' })
  useEffect(() => {
    const controller = new AbortController()
    setResource(startLoading)
    load(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setResource({ status: 'ready', data })
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setResource({ status: 'error', error })
      },
    )
    return () => controller.abort()
  }, [load])
  return resource
}
