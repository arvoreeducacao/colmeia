export type SyncLoop = { runNow(): Promise<boolean>; stop(): void }

export type SyncLoopOptions = {
  intervalMs: number
  run: () => Promise<unknown>
  onError: (error: unknown) => void
  schedule?: (callback: () => void, ms: number) => { unref?: () => void } | number
  cancel?: (handle: unknown) => void
}

export function startSyncLoop(options: SyncLoopOptions): SyncLoop {
  let running = false
  const runNow = async (): Promise<boolean> => {
    if (running) return false
    running = true
    try {
      await options.run()
      return true
    } catch (error) {
      options.onError(error)
      return false
    } finally {
      running = false
    }
  }
  const schedule = options.schedule ?? setInterval
  const cancel = options.cancel ?? ((handle: unknown) => clearInterval(handle as NodeJS.Timeout))
  const handle = schedule(() => void runNow(), options.intervalMs)
  if (typeof handle === 'object') handle.unref?.()
  return { runNow, stop: () => cancel(handle) }
}
