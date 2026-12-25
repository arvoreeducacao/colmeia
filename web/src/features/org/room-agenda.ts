import { dayLabel, localClock, localDate, zonedTime } from '../../../../src/admission/time.js'
import {
  bookingDaysAhead,
  lateStartMinutes,
  maxBookingMinutes,
  minBookingMinutes,
  overlaps,
  type RoomAgenda,
  type RoomAgendas,
  type RoomBooking,
  type RoomHolder,
  type RoomSlot,
  withoutSlot,
} from '../../../../src/org/room-booking.js'
import { interpolate } from '../../i18n/format.js'
import { messages } from './messages.js'

const text = messages.office.booking

export const minute = 60_000
export const extensionMinutes = 15
const quickMinutes = [15, 30, 60]

export type RoomState =
  { kind: 'unknown' } | { kind: 'free'; until: string | null } | { kind: 'busy'; until: string }

export function mergeSlots(slots: readonly RoomSlot[]): RoomSlot[] {
  const merged: RoomSlot[] = []
  for (const slot of [...slots].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))) {
    const last = merged.at(-1)
    if (!last || Date.parse(slot.startsAt) > Date.parse(last.endsAt)) merged.push({ ...slot })
    else if (Date.parse(slot.endsAt) > Date.parse(last.endsAt)) last.endsAt = slot.endsAt
  }
  return merged
}

export function roomState(agenda: Pick<RoomAgenda, 'busy'>, now: Date): RoomState {
  if (!agenda.busy) return { kind: 'unknown' }
  const at = now.getTime()
  const next = mergeSlots(agenda.busy).find((slot) => Date.parse(slot.endsAt) > at)
  if (!next) return { kind: 'free', until: null }
  if (Date.parse(next.startsAt) <= at) return { kind: 'busy', until: next.endsAt }
  return { kind: 'free', until: next.startsAt }
}

export function roomStateLabel(state: RoomState, timeZone: string): string {
  if (state.kind === 'unknown') return text.state.unknown
  if (state.kind === 'busy')
    return interpolate(text.state.busy, { time: localClock(new Date(state.until), timeZone) })
  if (!state.until) return text.state.free
  return interpolate(text.state.freeUntil, { time: localClock(new Date(state.until), timeZone) })
}

export type RoomStatus = { state: RoomState; label: string; holder: RoomHolder | null }
export type RoomStates = ReadonlyMap<string, RoomStatus>

export function holdersFrom(agenda: Pick<RoomAgenda, 'holders'>, now: Date): RoomHolder[] {
  return agenda.holders
    .filter((holder) => Date.parse(holder.endsAt) > now.getTime())
    .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt))
}

export function roomStates(agendas: RoomAgendas | null, now: Date): RoomStates {
  return new Map(
    (agendas?.rooms ?? []).map((agenda) => {
      const state = roomState(agenda, now)
      const holder = holdersFrom(agenda, now).find((candidate) => isRunning(candidate, now)) ?? null
      return [agenda.roomId, { state, label: roomStateLabel(state, agendas?.timeZone ?? 'UTC'), holder }]
    }),
  )
}

export function roomStatusText(status: RoomStatus): string {
  return [status.label, status.holder?.person.name].filter(Boolean).join(' · ')
}

export type RecentMove = {
  roomId: string
  freed: RoomSlot | null
  taken: RoomSlot | null
  until: number
}

function moveAgenda(agenda: RoomAgenda, { freed, taken }: RecentMove, isOnDay: (slot: RoomSlot) => boolean) {
  const left = freed && agenda.busy ? withoutSlot(agenda.busy, freed) : agenda.busy
  return {
    ...agenda,
    busy: left && taken && isOnDay(taken) ? mergeSlots([...left, taken]) : left,
    holders: agenda.holders.filter(
      (holder) => !freed || !overlaps(holder, freed) || holder.startsAt === taken?.startsAt,
    ),
  }
}

export function withRecentMoves(agendas: RoomAgendas, moves: readonly RecentMove[], now: Date): RoomAgendas {
  const live = moves.filter((move) => move.until > now.getTime())
  const isOnDay = (slot: RoomSlot) => localDate(new Date(slot.startsAt), agendas.timeZone) === agendas.date
  return {
    ...agendas,
    rooms: agendas.rooms.map((agenda) =>
      live
        .filter((move) => move.roomId === agenda.roomId)
        .reduce((current, move) => moveAgenda(current, move, isOnDay), agenda),
    ),
  }
}

export function keepMove(moves: readonly RecentMove[], move: RecentMove, now: Date): RecentMove[] {
  const { taken } = move
  const bookedAgain = (other: RecentMove) =>
    taken && other.freed && other.roomId === move.roomId && overlaps(other.freed, taken)
  return [...moves.filter((other) => other.until > now.getTime() && !bookedAgain(other)), move]
}

const plusMinutes = (iso: string, minutes: number) =>
  new Date(Date.parse(iso) + minutes * minute).toISOString()

export function startOfMinute(now: Date): string {
  return new Date(Math.floor(now.getTime() / minute) * minute).toISOString()
}

export type QuickChoice = { slot: RoomSlot; minutes: number | null }

export function quickChoices(state: RoomState, now: Date): QuickChoice[] {
  if (state.kind !== 'free') return []
  const startsAt = startOfMinute(now)
  const room = state.until
    ? (Date.parse(state.until) - Date.parse(startsAt)) / minute
    : Number.POSITIVE_INFINITY
  const fits = quickMinutes.filter((minutes) => minutes <= room)
  if (fits.length > 0)
    return fits.map((minutes) => ({ minutes, slot: { startsAt, endsAt: plusMinutes(startsAt, minutes) } }))
  return state.until && room >= minBookingMinutes
    ? [{ minutes: null, slot: { startsAt, endsAt: state.until } }]
    : []
}

export function firstConflict(busy: readonly RoomSlot[], slot: RoomSlot): RoomSlot | null {
  return mergeSlots(busy).find((taken) => overlaps(taken, slot)) ?? null
}

export function nextFreeStart(busy: readonly RoomSlot[], slot: RoomSlot): string {
  const length = (Date.parse(slot.endsAt) - Date.parse(slot.startsAt)) / minute
  let startsAt = slot.startsAt
  for (const taken of mergeSlots(busy)) {
    if (overlaps(taken, { startsAt, endsAt: plusMinutes(startsAt, length) })) startsAt = taken.endsAt
  }
  return startsAt
}

export function canExtend(booking: RoomBooking, busy: readonly RoomSlot[] | null): boolean {
  if (!busy) return false
  const extra = { startsAt: booking.endsAt, endsAt: plusMinutes(booking.endsAt, extensionMinutes) }
  const length = (Date.parse(extra.endsAt) - Date.parse(booking.startsAt)) / minute
  return length <= maxBookingMinutes && !busy.some((taken) => overlaps(taken, extra))
}

export function extendedEnd(booking: RoomBooking): string {
  return plusMinutes(booking.endsAt, extensionMinutes)
}

export function isRunning(slot: RoomSlot, now: Date): boolean {
  return Date.parse(slot.startsAt) <= now.getTime() && Date.parse(slot.endsAt) > now.getTime()
}

export function clockRange(slot: RoomSlot, timeZone: string): string {
  return interpolate(text.range, {
    from: localClock(new Date(slot.startsAt), timeZone),
    to: localClock(new Date(slot.endsAt), timeZone),
  })
}

export function whenShort(slot: RoomSlot, now: Date, timeZone: string): string {
  if (!isRunning(slot, now)) return clockRange(slot, timeZone)
  return interpolate(text.when.now, { time: localClock(new Date(slot.endsAt), timeZone) })
}

export function whenLabel(slot: RoomSlot, now: Date, timeZone: string): string {
  const range = clockRange(slot, timeZone)
  const date = localDate(new Date(slot.startsAt), timeZone)
  if (isRunning(slot, now))
    return interpolate(text.when.now, { time: localClock(new Date(slot.endsAt), timeZone) })
  if (date === localDate(now, timeZone)) return interpolate(text.when.today, { range })
  if (date === localDate(new Date(now.getTime() + 24 * 60 * minute), timeZone))
    return interpolate(text.when.tomorrow, { range })
  return interpolate(text.when.day, { day: dayLabel(date, timeZone), range })
}

export type BookingForm = { title: string; date: string | null; from: string | null; to: string | null }

export function formSlot(form: BookingForm, timeZone: string): RoomSlot | null {
  if (!form.date || !form.from || !form.to) return null
  return {
    startsAt: zonedTime(form.date, form.from, timeZone).toISOString(),
    endsAt: zonedTime(form.date, form.to, timeZone).toISOString(),
  }
}

export type TimeProblem = keyof typeof text.form.problems

export function timeProblem(
  form: BookingForm,
  timeZone: string,
  now: Date,
  own?: RoomSlot,
): TimeProblem | null {
  const slot = formSlot(form, timeZone)
  if (!slot) return 'missing'
  const length = (Date.parse(slot.endsAt) - Date.parse(slot.startsAt)) / minute
  if (length <= 0) return 'backwards'
  if (length < minBookingMinutes) return 'tooShort'
  if (length > maxBookingMinutes) return 'tooLong'
  const kept = own && Date.parse(own.startsAt) === Date.parse(slot.startsAt)
  if (Date.parse(slot.endsAt) <= now.getTime()) return 'past'
  if (!kept && Date.parse(slot.startsAt) < now.getTime() - lateStartMinutes * minute) return 'past'
  return null
}

const minutesOf = (clock: string) => {
  const [hours = 0, minutes = 0] = clock.split(':').map(Number)
  return hours * 60 + minutes
}
const clockOf = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`

export function formLength({ from, to }: Pick<BookingForm, 'from' | 'to'>): number | null {
  if (!from || !to) return null
  const length = minutesOf(to) - minutesOf(from)
  return length > 0 ? length : null
}

export function moveStart(form: BookingForm, from: string | null, length: number | null): BookingForm {
  if (!from || !length) return { ...form, from }
  const end = minutesOf(from) + length
  return end < 24 * 60 ? { ...form, from, to: clockOf(end) } : { ...form, from }
}

export function lastBookableDate(now: Date, timeZone: string): string {
  return localDate(new Date(now.getTime() + bookingDaysAhead * 24 * 60 * minute), timeZone)
}

const defaultMinutes = 30
const dayEnd = 24 * 60 - 1

export function suggestedForm(
  agenda: Pick<RoomAgenda, 'busy'> | undefined,
  now: Date,
  timeZone: string,
): BookingForm {
  const quarter = 15 * minute
  const startsAt = new Date(Math.ceil(now.getTime() / quarter) * quarter).toISOString()
  const free = nextFreeStart(agenda?.busy ?? [], { startsAt, endsAt: plusMinutes(startsAt, defaultMinutes) })
  const from = localClock(new Date(free), timeZone)
  const to = clockOf(Math.min(dayEnd, minutesOf(from) + defaultMinutes))
  return { title: text.form.defaultTitle, date: localDate(new Date(free), timeZone), from, to }
}

export function formOf(booking: RoomBooking, timeZone: string): BookingForm {
  return {
    title: booking.title,
    date: localDate(new Date(booking.startsAt), timeZone),
    from: localClock(new Date(booking.startsAt), timeZone),
    to: localClock(new Date(booking.endsAt), timeZone),
  }
}

const stripFrom = 7 * 60
const stripTo = 21 * 60

export type StripBlock = { startsAt: string; left: number; width: number }
export type DayStrip = {
  hours: { label: string; left: number }[]
  busy: StripBlock[]
  chosen: StripBlock | null
}

export function dayStrip(
  busy: readonly RoomSlot[],
  chosen: RoomSlot | null,
  date: string,
  timeZone: string,
): DayStrip {
  const midnight = zonedTime(date, '00:00', timeZone).getTime()
  const inDay = (iso: string) => Math.min(24 * 60, Math.max(0, (Date.parse(iso) - midnight) / minute))
  const spans = mergeSlots(busy).map((slot) => ({
    startsAt: slot.startsAt,
    from: inDay(slot.startsAt),
    to: inDay(slot.endsAt),
  }))
  const picked =
    chosen && Date.parse(chosen.endsAt) > Date.parse(chosen.startsAt)
      ? { startsAt: chosen.startsAt, from: inDay(chosen.startsAt), to: inDay(chosen.endsAt) }
      : null
  const all = picked ? [...spans, picked] : spans
  const from = Math.floor(Math.min(stripFrom, ...all.map((span) => span.from)) / 60) * 60
  const to = Math.ceil(Math.max(stripTo, ...all.map((span) => span.to)) / 60) * 60
  const left = (at: number) => ((at - from) / (to - from)) * 100
  const block = (span: { startsAt: string; from: number; to: number }): StripBlock => ({
    startsAt: span.startsAt,
    left: left(span.from),
    width: left(span.to) - left(span.from),
  })
  const hours = []
  for (let hour = Math.ceil(from / 120) * 120; hour < to; hour += 120)
    hours.push({ label: interpolate(text.form.hour, { hour: hour / 60 }), left: left(hour) })
  return { hours, busy: spans.map(block), chosen: picked && block(picked) }
}

const listFormat = new Intl.ListFormat('pt-BR', { type: 'conjunction' })

export function busyText(busy: readonly RoomSlot[], timeZone: string): string {
  if (busy.length === 0) return text.form.freeDay
  return interpolate(text.form.busyDay, {
    times: listFormat.format(mergeSlots(busy).map((slot) => clockRange(slot, timeZone))),
  })
}
