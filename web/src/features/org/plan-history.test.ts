import { describe, expect, it } from 'vitest'
import { exampleDeskId, exampleOfficePlan } from '../../../../src/org/office-fixtures.js'
import type { OfficePlan } from '../../../../src/org/plan.js'
import { findDesk, updateDesk } from './plan-edit.js'
import { absorbSeats, checkpoint, drift, record, redo, startHistory, undo } from './plan-history.js'

const named = (revision: number): OfficePlan => ({ ...exampleOfficePlan, revision })

describe('plan history', () => {
  it('undoes and redoes each change in order', () => {
    const a = named(1)
    const b = named(2)
    const c = named(3)
    let history = record(record(startHistory(a), b), c)
    history = undo(history)
    expect(history.plan).toBe(b)
    history = undo(history)
    expect(history.plan).toBe(a)
    expect(undo(history)).toBe(history)
    history = redo(history)
    expect(history.plan).toBe(b)
    history = redo(history)
    expect(history.plan).toBe(c)
    expect(redo(history)).toBe(history)
  })

  it('drops the redo steps when a new change comes after an undo', () => {
    const history = record(undo(record(startHistory(named(1)), named(2))), named(3))
    expect(history.future).toEqual([])
    expect(history.past).toHaveLength(1)
  })

  it('keeps typing in one field as a single step', () => {
    const history = record(record(startHistory(named(1)), named(2), 'name'), named(3), 'name')
    expect(history.past).toHaveLength(1)
    expect(undo(history).plan.revision).toBe(1)
  })

  it('turns a whole drag into one step', () => {
    let history = checkpoint(startHistory(named(1)))
    history = drift(drift(history, named(2)), named(3))
    expect(history.plan.revision).toBe(3)
    expect(undo(history).plan.revision).toBe(1)
  })
})

describe('absorbing seat changes', () => {
  it('applies the seats to the plan and to every undo and redo step', () => {
    const first = updateDesk(exampleOfficePlan, exampleDeskId(4, 20), { note: 'A' })
    const second = updateDesk(first, exampleDeskId(4, 20), { note: 'B' })
    const history = undo(record(record(startHistory(exampleOfficePlan), first), second))
    const seats = [{ deskId: exampleDeskId(4, 27), personId: '00000000-0000-4000-8000-000000000099' }]
    const absorbed = absorbSeats(history, seats)
    for (const plan of [absorbed.plan, ...absorbed.past, ...absorbed.future]) {
      expect(findDesk(plan, exampleDeskId(4, 27))?.desk.personId).toBe(seats[0]?.personId)
    }
    expect(findDesk(absorbed.plan, exampleDeskId(4, 20))?.desk.note).toBe('A')
    expect(absorbSeats(history, [])).toBe(history)
  })
})
