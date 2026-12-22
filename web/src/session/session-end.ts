import { useSyncExternalStore } from 'react'

export const signInPath = '/auth/google/start'
export const signInPage = '/sign-in'

let ended = false
const listeners = new Set<() => void>()

export function noteSessionEnd(): void {
  if (ended) return
  ended = true
  for (const listener of listeners) listener()
}

export const hasSessionEnded = () => ended

type Place = Pick<Location, 'pathname' | 'search'>

const pathOf = ({ pathname, search }: Place): string | null => {
  const params = new URLSearchParams(search)
  if (pathname === signInPage) return params.get('return_to')
  params.delete('auth_error')
  params.delete('return_to')
  const query = params.toString()
  const path = `${pathname}${query ? `?${query}` : ''}`
  return path === '/' ? null : path
}

export function signInPageFor(place: Place): string {
  const params = new URLSearchParams()
  const error = new URLSearchParams(place.search).get('auth_error')
  const path = pathOf(place)
  if (error) params.set('auth_error', error)
  if (path) params.set('return_to', path)
  const query = params.toString()
  return `${signInPage}${query ? `?${query}` : ''}`
}

export function signInHref(place: Place): string {
  const path = pathOf(place)
  return path ? `${signInPath}?return_to=${encodeURIComponent(path)}` : signInPath
}

export function useSessionEnded(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    hasSessionEnded,
    () => false,
  )
}
