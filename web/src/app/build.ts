import { useSyncExternalStore } from 'react'

export const BUILD_HEADER = 'x-colmeia-build'

export function buildOf(scriptSrc: string | null | undefined): string | null {
  const found = scriptSrc?.match(/\/assets\/index-([\w-]+)\.js$/)
  return found?.[1] ?? null
}

export function loadedBuild(): string | null {
  if (typeof document === 'undefined') return null
  const script = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]')
  return buildOf(script?.src)
}

let stale = false
const listeners = new Set<() => void>()

export function markStale(): void {
  if (stale) return
  stale = true
  for (const listener of listeners) listener()
}

export function isStale(): boolean {
  return stale
}

export function noteServerBuild(serverBuild: string | null, own: string | null = loadedBuild()): void {
  if (serverBuild && own && serverBuild !== own) markStale()
}

export function isAssetFailure(target: EventTarget | null): boolean {
  if (typeof HTMLScriptElement !== 'undefined' && target instanceof HTMLScriptElement)
    return target.src.includes('/assets/')
  if (typeof HTMLLinkElement !== 'undefined' && target instanceof HTMLLinkElement)
    return target.href.includes('/assets/') && target.rel === 'stylesheet'
  return false
}

export function watchAssetFailures(target: Pick<Window, 'addEventListener'> = window): void {
  target.addEventListener(
    'error',
    (event) => {
      if (isAssetFailure(event.target)) markStale()
    },
    true,
  )
  target.addEventListener('vite:preloadError', () => markStale())
}

export function useStaleBuild(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    isStale,
    () => false,
  )
}
