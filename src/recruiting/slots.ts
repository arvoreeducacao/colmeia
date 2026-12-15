import type { BusyInterval } from './ports.js'

export type WorkingHours = { utcOffsetMinutes: number; startHour: number; endHour: number }

export const defaultWorkingHours: WorkingHours = { utcOffsetMinutes: -180, startHour: 9, endHour: 18 }

const MINUTE = 60_000
const STEP_MINUTES = 30

export function freeSlots(input: {
  busy?: readonly BusyInterval[]
  from: Date
  days: number
  durationMinutes: number
  hours?: WorkingHours
  limit?: number
}): { startsAt: string; endsAt: string }[] {
  const hours = input.hours ?? defaultWorkingHours
  const limit = input.limit ?? 3
  const busy = (input.busy ?? []).map(
    (interval) => [Date.parse(interval.start), Date.parse(interval.end)] as const,
  )
  const offset = hours.utcOffsetMinutes * MINUTE
  const localStart = new Date(input.from.getTime() + offset)
  const firstDay = Date.UTC(localStart.getUTCFullYear(), localStart.getUTCMonth(), localStart.getUTCDate())
  const slots: { startsAt: string; endsAt: string }[] = []
  for (let day = 0; day < input.days && slots.length < limit; day++) {
    const dayStart = firstDay + day * 24 * 60 * MINUTE
    const weekday = new Date(dayStart).getUTCDay()
    if (weekday === 0 || weekday === 6) continue
    for (
      let minute = hours.startHour * 60;
      minute + input.durationMinutes <= hours.endHour * 60 && slots.length < limit;
      minute += STEP_MINUTES
    ) {
      const start = dayStart + minute * MINUTE - offset
      const end = start + input.durationMinutes * MINUTE
      if (start < input.from.getTime()) continue
      if (busy.some(([busyStart, busyEnd]) => busyStart < end && busyEnd > start)) continue
      slots.push({ startsAt: new Date(start).toISOString(), endsAt: new Date(end).toISOString() })
    }
  }
  return slots
}

export function formatLocal(iso: string, hours: WorkingHours): string {
  const local = new Date(Date.parse(iso) + hours.utcOffsetMinutes * 60_000)
  const pad = (value: number) => String(value).padStart(2, '0')
  const minute = local.getUTCMinutes()
  return `${pad(local.getUTCDate())}/${pad(local.getUTCMonth() + 1)} às ${pad(local.getUTCHours())}h${minute ? pad(minute) : ''}`
}
