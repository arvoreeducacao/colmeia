import { describe, expect, it } from 'vitest'
import { exampleOfficePlan } from '../../../../src/org/office-fixtures.js'
import type { OfficePlan } from '../../../../src/org/plan.js'
import { checkpoint, drift, record, redo, startHistory, undo } from './plan-history.js'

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
