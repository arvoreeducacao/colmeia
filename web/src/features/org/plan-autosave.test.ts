import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exampleDeskId, exampleOfficePlan } from '../../../../src/org/office-fixtures.js'
import type { OfficePlan } from '../../../../src/org/plan.js'
import type { SaveOutcome } from './plan-api.js'
import { createAutosaver, type SaveState } from './plan-autosave.js'
import { findDesk, seatPerson, updateDesk } from './plan-edit.js'
import type { SeatDrift } from './plan-merge.js'

const edited = (name: string): OfficePlan => ({
  ...exampleOfficePlan,
  floors: exampleOfficePlan.floors.map((floor, index) => (index === 0 ? { ...floor, name } : floor)),
})

function setup(outcomes: ((plan: OfficePlan) => SaveOutcome)[]) {
  const states: SaveState['status'][] = []
  const sent: OfficePlan[] = []
  const save = vi.fn(async (plan: OfficePlan) => {
    sent.push(plan)
    const next =
      outcomes.shift() ??
      ((saved: OfficePlan) => ({ status: 'saved', plan: { ...saved, revision: saved.revision + 1 } }))
    return next(plan)
  })
  const saver = createAutosaver({
    revision: 3,
    save,
    delay: 1000,
    onState: (state) => states.push(state.status),
  })
  return { saver, save, sent, states }
}

describe('plan autosave', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('waits for a pause in editing and saves the latest plan once', async () => {
    const { saver, save, sent, states } = setup([])
    saver.schedule(edited('A'))
    await vi.advanceTimersByTimeAsync(500)
    saver.schedule(edited('B'))
    await vi.advanceTimersByTimeAsync(999)
    expect(save).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(sent.map((plan) => plan.floors[0]?.name)).toEqual(['B'])
    expect(states).toEqual(['pending', 'pending', 'saving', 'saved'])
  })

  it('sends the revision the server gave on the last save', async () => {
    const { saver, sent } = setup([])
    saver.schedule(edited('A'))
    await vi.advanceTimersByTimeAsync(1000)
    saver.schedule(edited('B'))
    await vi.advanceTimersByTimeAsync(1000)
    expect(sent.map((plan) => plan.revision)).toEqual([3, 4])
  })

  it('saves again when an edit arrives while a save is running', async () => {
    const sent: string[] = []
    const states: SaveState['status'][] = []
    let finish: () => void = () => undefined
    const save = async (plan: OfficePlan): Promise<SaveOutcome> => {
      sent.push(plan.floors[0]?.name ?? '')
      if (sent.length === 1)
        await new Promise<void>((resolve) => {
          finish = resolve
        })
      return { status: 'saved', plan: { ...plan, revision: plan.revision + 1 } }
    }
    const saver = createAutosaver({
      revision: 3,
      save,
      delay: 1000,
      onState: (state) => states.push(state.status),
    })
    saver.schedule(edited('A'))
    await vi.advanceTimersByTimeAsync(1000)
    saver.schedule(edited('B'))
    await vi.advanceTimersByTimeAsync(1000)
    expect(sent).toEqual(['A'])
    finish()
    await vi.advanceTimersByTimeAsync(1000)
    expect(sent).toEqual(['A', 'B'])
    expect(states.at(-1)).toBe('saved')
  })

  it('stops saving after a stale revision until the plan is reloaded', async () => {
    const { saver, save, states } = setup([() => ({ status: 'stale' })])
    saver.schedule(edited('A'))
    await vi.advanceTimersByTimeAsync(1000)
    saver.schedule(edited('B'))
    await vi.advanceTimersByTimeAsync(5000)
    expect(save).toHaveBeenCalledTimes(1)
    expect(states.at(-1)).toBe('failed')
  })

  it('keeps the plan after a failed save and sends it on retry', async () => {
    const { saver, sent, states } = setup([() => ({ status: 'failed' })])
    saver.schedule(edited('A'))
    await vi.advanceTimersByTimeAsync(1000)
    expect(states.at(-1)).toBe('failed')
    saver.retry()
    await vi.advanceTimersByTimeAsync(0)
    expect(sent.map((plan) => plan.floors[0]?.name)).toEqual(['A', 'A'])
    expect(states.at(-1)).toBe('saved')
  })

  it('saves right away when asked to flush', async () => {
    const { saver, sent } = setup([])
    saver.schedule(edited('A'))
    await saver.flush()
    expect(sent).toHaveLength(1)
  })
})

describe('plan autosave after someone changes their own desk', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const desk27 = exampleDeskId(4, 27)
  const mover = findDesk(exampleOfficePlan, exampleDeskId(4, 25))?.desk.personId as string
  const moved: OfficePlan = { ...seatPerson(exampleOfficePlan, desk27, mover), revision: 4 }

  function absorbing(remote: () => Promise<OfficePlan>, outcomes: ((plan: OfficePlan) => SaveOutcome)[]) {
    const states: SaveState['status'][] = []
    const sent: OfficePlan[] = []
    const absorbed: SeatDrift[][] = []
    const save = vi.fn(async (plan: OfficePlan) => {
      sent.push(plan)
      const next =
        outcomes.shift() ??
        ((saved: OfficePlan) => ({ status: 'saved', plan: { ...saved, revision: saved.revision + 1 } }))
      return next(plan)
    })
    const saver = createAutosaver({
      revision: exampleOfficePlan.revision,
      save,
      delay: 1000,
      onState: (state) => states.push(state.status),
      absorb: { base: exampleOfficePlan, load: remote, onAbsorb: (seats) => absorbed.push(seats) },
    })
    return { saver, sent, states, absorbed }
  }

  it('merges the seat change into the draft and saves on the new revision', async () => {
    const { saver, sent, states, absorbed } = absorbing(async () => moved, [() => ({ status: 'stale' })])
    saver.schedule(edited('Térreo'))
    await vi.advanceTimersByTimeAsync(1000)
    expect(absorbed).toEqual([
      [
        { deskId: exampleDeskId(4, 25), personId: null },
        { deskId: desk27, personId: mover },
      ],
    ])
    await vi.advanceTimersByTimeAsync(1000)
    expect(sent).toHaveLength(2)
    expect(sent[1]?.revision).toBe(4)
    expect(sent[1]?.floors[0]?.name).toBe('Térreo')
    expect(findDesk(sent[1] as OfficePlan, desk27)?.desk.personId).toBe(mover)
    expect(states).toEqual(['pending', 'saving', 'pending', 'saving', 'saved'])
  })

  it('shows the reload warning when the draft touched the same desk', async () => {
    const local = updateDesk(exampleOfficePlan, desk27, { note: 'EUA' })
    const { saver, sent, states, absorbed } = absorbing(async () => moved, [() => ({ status: 'stale' })])
    saver.schedule(local)
    await vi.advanceTimersByTimeAsync(5000)
    expect(absorbed).toEqual([])
    expect(sent).toHaveLength(1)
    expect(states.at(-1)).toBe('failed')
  })

  it('shows the reload warning when the latest plan does not load', async () => {
    const { saver, sent, states } = absorbing(async () => {
      throw new Error('offline')
    }, [() => ({ status: 'stale' })])
    saver.schedule(edited('Térreo'))
    await vi.advanceTimersByTimeAsync(5000)
    expect(sent).toHaveLength(1)
    expect(states.at(-1)).toBe('failed')
  })

  it('gives up after a few merges in a row that still come back stale', async () => {
    const stale = () => ({ status: 'stale' }) as const
    const { saver, sent, states } = absorbing(async () => moved, [stale, stale, stale, stale, stale])
    saver.schedule(edited('Térreo'))
    await vi.advanceTimersByTimeAsync(10000)
    expect(sent).toHaveLength(4)
    expect(states.at(-1)).toBe('failed')
  })
})
