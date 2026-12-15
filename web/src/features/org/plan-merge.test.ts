import { describe, expect, it } from 'vitest'
import { exampleDeskId, exampleOfficePlan } from '../../../../src/org/office-fixtures.js'
import type { OfficePlan } from '../../../../src/org/plan.js'
import {
  findDesk,
  moveIsland,
  removeDesk,
  seatPerson,
  updateDesk,
  updateFloor,
  updateIsland,
} from './plan-edit.js'
import { applySeats, mergeSeatDrift } from './plan-merge.js'

const base = exampleOfficePlan
const desk = (label: number) => exampleDeskId(4, label)
const personAt = (plan: OfficePlan, label: number) => findDesk(plan, desk(label))?.desk.personId ?? null
const islandOf = (label: number) => {
  const island = findDesk(base, desk(label))?.island
  if (!island) throw new Error(`no island for desk ${label}`)
  return island.id
}
const mover = personAt(base, 25) as string
const remoteMove = (plan: OfficePlan = base): OfficePlan => ({
  ...seatPerson(plan, desk(27), mover),
  revision: plan.revision + 1,
})

describe('merging seat changes into an open plan draft', () => {
  it('keeps the draft edits and takes the desk someone picked for themselves', () => {
    const local = updateDesk(updateIsland(base, islandOf(20), { label: 'Produto' }), desk(20), {
      note: 'Visitas',
    })
    const merge = mergeSeatDrift({ base, local, remote: remoteMove() })
    expect(merge.status).toBe('merged')
    if (merge.status !== 'merged') return
    expect(merge.seats).toEqual([
      { deskId: desk(25), personId: null },
      { deskId: desk(27), personId: mover },
    ])
    expect(merge.plan.revision).toBe(base.revision + 1)
    expect(personAt(merge.plan, 25)).toBeNull()
    expect(personAt(merge.plan, 27)).toBe(mover)
    expect(findDesk(merge.plan, desk(20))?.desk.note).toBe('Visitas')
    expect(findDesk(merge.plan, desk(20))?.island.label).toBe('Produto')
  })

  it('takes a desk someone left', () => {
    const remote = { ...seatPerson(base, desk(25), null), revision: base.revision + 1 }
    const merge = mergeSeatDrift({
      base,
      local: updateFloor(base, base.floors[0]?.id ?? '', { name: 'Térreo' }),
      remote,
    })
    expect(merge.status).toBe('merged')
    if (merge.status !== 'merged') return
    expect(personAt(merge.plan, 25)).toBeNull()
    expect(merge.plan.floors[0]?.name).toBe('Térreo')
  })

  it('still merges when the island was only moved or renamed in the draft', () => {
    const island = findDesk(base, desk(27))?.island
    const local = moveIsland(
      updateIsland(base, islandOf(27), { label: 'Gente' }),
      islandOf(27),
      (island?.x ?? 0) + 40,
      island?.y ?? 0,
    )
    expect(mergeSeatDrift({ base, local, remote: remoteMove() }).status).toBe('merged')
  })

  it('conflicts when the draft edited the same desk', () => {
    const local = updateDesk(base, desk(27), { note: 'Liderança' })
    expect(mergeSeatDrift({ base, local, remote: remoteMove() })).toEqual({ status: 'conflict' })
  })

  it('conflicts when the draft seated someone else at that desk', () => {
    const other = personAt(base, 1) as string
    const local = seatPerson(base, desk(27), other)
    expect(mergeSeatDrift({ base, local, remote: remoteMove() })).toEqual({ status: 'conflict' })
  })

  it('conflicts when the draft changed the desks of the same island', () => {
    const local = removeDesk(base, desk(29))
    expect(mergeSeatDrift({ base, local, remote: remoteMove() })).toEqual({ status: 'conflict' })
  })

  it('conflicts when the draft removed the desk that was taken', () => {
    const local = removeDesk(base, desk(27))
    expect(mergeSeatDrift({ base, local, remote: remoteMove() })).toEqual({ status: 'conflict' })
  })

  it('conflicts when the draft moved the same person somewhere else', () => {
    const local = seatPerson(base, desk(5), mover)
    expect(mergeSeatDrift({ base, local, remote: remoteMove() })).toEqual({ status: 'conflict' })
  })

  it('conflicts when someone changed more than seats', () => {
    const remote = { ...updateDesk(remoteMove(), desk(33), { note: 'EUA' }), revision: base.revision + 1 }
    expect(mergeSeatDrift({ base, local: base, remote })).toEqual({ status: 'conflict' })
  })

  it('leaves a plan alone when there is nothing to apply', () => {
    expect(applySeats(base, [])).toBe(base)
  })
})
