import { useCallback, useEffect, useRef, useState } from 'react'
import { type Resource, startLoading } from '../../api/use-resource.js'

export type Loader<T> = {
  state: Resource<T>
  reload: () => void
  replace: (data: T) => void
}

export function useLoader<T>(load: () => Promise<T>): Loader<T> {
  const [state, setState] = useState<Resource<T>>({ status: 'loading' })
  const ticket = useRef(0)

  const reload = useCallback(() => {
    ticket.current += 1
    const current = ticket.current
    setState(startLoading)
    load().then(
      (data) => {
        if (ticket.current === current) setState({ status: 'ready', data })
      },
      (error: unknown) => {
        if (ticket.current === current) setState({ status: 'error', error })
      },
    )
  }, [load])

  useEffect(() => {
    reload()
    return () => {
      ticket.current += 1
    }
  }, [reload])

  const replace = useCallback((data: T) => {
    ticket.current += 1
    setState({ status: 'ready', data })
  }, [])

  return { state, reload, replace }
}
