import type { OfficePlan } from '../../../../src/org/plan.js'
import type { SaveOutcome } from './plan-api.js'
import { mergeSeatDrift, type SeatDrift } from './plan-merge.js'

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

export type SeatAbsorber = {
  base: OfficePlan
  load: () => Promise<OfficePlan>
  onAbsorb: (seats: SeatDrift[]) => void
}

const absorbLimit = 3

export function createAutosaver({
  revision,
  save,
  onState,
  delay = autosaveDelay,
  absorb,
}: {
  revision: number
  save: (plan: OfficePlan) => Promise<SaveOutcome>
  onState: (state: SaveState) => void
  delay?: number
  absorb?: SeatAbsorber
}): Autosaver {
  let current = revision
  let base = absorb?.base ?? null
  let absorbed = 0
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
      const absorbedSeats = outcome.status === 'stale' && (await absorbSeats(plan))
      running = null
      if (absorbedSeats) return
      if (outcome.status === 'saved') {
        current = outcome.plan.revision
        base = outcome.plan
        absorbed = 0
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

  const absorbSeats = async (local: OfficePlan): Promise<boolean> => {
    if (!absorb || !base || absorbed >= absorbLimit) return false
    absorbed += 1
    const remote = await absorb.load().catch(() => null)
    if (!remote) return false
    const merge = mergeSeatDrift({ base, local: queued ?? local, remote })
    if (merge.status === 'conflict') return false
    base = remote
    current = remote.revision
    queued = merge.plan
    absorb.onAbsorb(merge.seats)
    onState({ status: 'pending' })
    arm()
    return true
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
