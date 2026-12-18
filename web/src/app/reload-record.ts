export const reloadReasonKey = 'colmeia-reload-reason'

export type ReloadReason = 'browser_reload' | 'chunk_recovery'

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

export function reloadReason(navigationType: string | undefined, marked: string | null): ReloadReason | null {
  if (marked === 'chunk_recovery') return 'chunk_recovery'
  return navigationType === 'reload' ? 'browser_reload' : null
}

export function reloadForNewVersion(
  storage: Store = sessionStorage,
  reload = () => window.location.reload(),
) {
  storage.setItem(reloadReasonKey, 'chunk_recovery')
  reload()
}

export function recordReload({
  storage,
  navigationType,
  route,
  build,
  send,
}: {
  storage: Store
  navigationType: string | undefined
  route: string
  build: string | null
  send: (body: string) => void
}): ReloadReason | null {
  const reason = reloadReason(navigationType, storage.getItem(reloadReasonKey))
  storage.removeItem(reloadReasonKey)
  if (reason) send(JSON.stringify({ kind: 'page_reload', reason, route, build }))
  return reason
}

export function recordThisReload(build: string | null): void {
  const [entry] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[]
  recordReload({
    storage: sessionStorage,
    navigationType: entry?.type,
    route: window.location.pathname,
    build,
    send: (body) => {
      void fetch('/api/client-events', {
        method: 'POST',
        credentials: 'same-origin',
        keepalive: true,
        headers: { 'content-type': 'application/json' },
        body,
      }).catch(() => undefined)
    },
  })
}
