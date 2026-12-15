import type { OfficePlan } from '../../../../src/org/plan.js'
import type { SaveOutcome } from './plan-api.js'

export type SaveFailure = Exclude<SaveOutcome['status'], 'saved'>

export type SaveState =
  | { status: 'saved' }
  | { status: 'pending' }
  | { status: 'saving' }
  | { status: 'failed'; failure: SaveFailure }

export type Autosaver = {
  schedule: (plan: OfficePlan) => void
  retry: () => void
  flush: () => Promise<void>
  dispose: () => void
}

export const autosaveDelay = 1200

export function createAutosaver({
  revision,
  save,
  onState,
  delay = autosaveDelay,
}: {
  revision: number
  save: (plan: OfficePlan) => Promise<SaveOutcome>
  onState: (state: SaveState) => void
  delay?: number
}): Autosaver {
  let current = revision
  let queued: OfficePlan | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let running: Promise<void> | null = null
  let blocked = false

  const clear = () => {
    if (timer) clearTimeout(timer)
    timer = null
  }

  const arm = () => {
    clear()
    timer = setTimeout(() => {
      timer = null
      void run()
    }, delay)
  }

  const run = async (): Promise<void> => {
    if (running) return running
    const plan = queued
    if (!plan || blocked) return
    queued = null
    onState({ status: 'saving' })
    running = (async () => {
      const outcome = await save({ ...plan, revision: current })
      running = null
      if (outcome.status === 'saved') {
        current = outcome.plan.revision
        if (queued) {
          onState({ status: 'pending' })
          arm()
        } else onState({ status: 'saved' })
        return
      }
      if (outcome.status === 'stale' || outcome.status === 'forbidden') blocked = true
      queued = queued ?? plan
      onState({ status: 'failed', failure: outcome.status })
    })()
    return running
  }

  return {
    schedule(plan) {
      queued = plan
      if (blocked) return
      if (!running) onState({ status: 'pending' })
      arm()
    },
    retry() {
      clear()
      void run()
    },
    async flush() {
      clear()
      if (running) await running
      await run()
    },
    dispose: clear,
  }
}
