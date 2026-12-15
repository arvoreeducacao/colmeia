import type { OfficePlan } from '../../../../src/org/plan.js'
import { applySeats, type SeatDrift } from './plan-merge.js'

export const historyLimit = 100

export type PlanHistory = {
  plan: OfficePlan
  past: OfficePlan[]
  future: OfficePlan[]
  lastKey: string | null
}

export function startHistory(plan: OfficePlan): PlanHistory {
  return { plan, past: [], future: [], lastKey: null }
}

export function record(history: PlanHistory, next: OfficePlan, key: string | null = null): PlanHistory {
  if (next === history.plan) return history
  const coalesce = key !== null && key === history.lastKey
  return {
    plan: next,
    past: coalesce ? history.past : [...history.past.slice(-historyLimit + 1), history.plan],
    future: [],
    lastKey: key,
  }
}

export function checkpoint(history: PlanHistory): PlanHistory {
  return {
    ...history,
    past: [...history.past.slice(-historyLimit + 1), history.plan],
    future: [],
    lastKey: null,
  }
}

export function drift(history: PlanHistory, next: OfficePlan): PlanHistory {
  return next === history.plan ? history : { ...history, plan: next }
}

export function undo(history: PlanHistory): PlanHistory {
  const previous = history.past.at(-1)
  if (!previous) return history
  return {
    plan: previous,
    past: history.past.slice(0, -1),
    future: [history.plan, ...history.future],
    lastKey: null,
  }
}

export function redo(history: PlanHistory): PlanHistory {
  const [next, ...rest] = history.future
  if (!next) return history
  return { plan: next, past: [...history.past, history.plan], future: rest, lastKey: null }
}

export function absorbSeats(history: PlanHistory, seats: SeatDrift[]): PlanHistory {
  if (seats.length === 0) return history
  return {
    ...history,
    plan: applySeats(history.plan, seats),
    past: history.past.map((plan) => applySeats(plan, seats)),
    future: history.future.map((plan) => applySeats(plan, seats)),
  }
}
