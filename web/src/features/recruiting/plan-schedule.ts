import { maxScheduleDays } from './api/schemas.js'

const BRASILIA_OFFSET_MS = 3 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

export type ScheduleDraft = { date: string | null; time: string | null }
export type Schedule = { at: string | null; problem: 'half' | 'range' | null }

const inBrasilia = (at: string | number) =>
  new Date((typeof at === 'number' ? at : Date.parse(at)) - BRASILIA_OFFSET_MS).toISOString()

export function draftOf(at: string | null): ScheduleDraft {
  if (!at) return { date: null, time: null }
  const local = inBrasilia(at)
  return { date: local.slice(0, 10), time: local.slice(11, 16) }
}

export function scheduleOf(draft: ScheduleDraft, saved: string | null, now: number): Schedule {
  if (!draft.date && !draft.time) return { at: null, problem: null }
  if (!draft.date || !draft.time) return { at: null, problem: 'half' }
  const at = new Date(`${draft.date}T${draft.time}:00-03:00`).toISOString()
  if (saved && Date.parse(saved) === Date.parse(at)) return { at: saved, problem: null }
  const wait = Date.parse(at) - now
  return { at, problem: wait > 0 && wait <= maxScheduleDays * DAY_MS ? null : 'range' }
}

export function scheduleBounds(now: number): { min: string; max: string } {
  return {
    min: inBrasilia(now).slice(0, 10),
    max: inBrasilia(now + maxScheduleDays * DAY_MS).slice(0, 10),
  }
}

export const formatSchedule = (at: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    day: 'numeric',
    month: 'long',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(at))
