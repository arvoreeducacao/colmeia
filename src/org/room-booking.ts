import { z } from 'zod'

export const minBookingMinutes = 5
export const maxBookingMinutes = 240
export const bookingDaysAhead = 31
export const lateStartMinutes = 10

const minute = 60_000

const instant = z.iso.datetime({ offset: true }).transform((value) => new Date(value).toISOString())
const bookingTitle = z.string().trim().min(1).max(120)

export const roomSlotSchema = z.object({ startsAt: z.iso.datetime(), endsAt: z.iso.datetime() })
export type RoomSlot = z.infer<typeof roomSlotSchema>

export const roomHolderSchema = roomSlotSchema.extend({
  person: z.object({ id: z.string().min(1), name: z.string().min(1) }),
})
export type RoomHolder = z.infer<typeof roomHolderSchema>

export const roomAgendaSchema = z.object({
  roomId: z.string().min(1),
  busy: z.array(roomSlotSchema).nullable(),
  holders: z.array(roomHolderSchema),
  calendarUrl: z.url(),
})
export type RoomAgenda = z.infer<typeof roomAgendaSchema>

export const roomAgendasSchema = z.object({
  date: z.iso.date(),
  timeZone: z.string().min(1),
  rooms: z.array(roomAgendaSchema),
})
export type RoomAgendas = z.infer<typeof roomAgendasSchema>

export const bookingAnswers = ['accepted', 'pending', 'declined'] as const
export type BookingAnswer = (typeof bookingAnswers)[number]

export const roomBookingSchema = z.object({
  id: z.string().min(1),
  roomId: z.string().min(1),
  roomName: z.string().min(1),
  title: z.string(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  answer: z.enum(bookingAnswers),
  url: z.url().nullable(),
})
export type RoomBooking = z.infer<typeof roomBookingSchema>

export const roomBookingsSchema = z.object({ bookings: z.array(roomBookingSchema) })

export const bookRoomRequestSchema = z.strictObject({
  title: bookingTitle,
  startsAt: instant,
  endsAt: instant,
})
export type BookRoomRequest = z.infer<typeof bookRoomRequestSchema>

export const changeBookingRequestSchema = z
  .strictObject({
    title: bookingTitle.optional(),
    startsAt: instant.optional(),
    endsAt: instant.optional(),
  })
  .refine((change) => Object.values(change).some((value) => value !== undefined), {
    message: 'empty_change',
  })
export type ChangeBookingRequest = z.infer<typeof changeBookingRequestSchema>

export const bookingRefusals = [
  'room_busy',
  'invalid_time',
  'unknown_room',
  'unknown_booking',
  'room_without_calendar',
  'not_present',
  'calendar_unavailable',
] as const
export type BookingRefusal = (typeof bookingRefusals)[number]
export const bookingRefusalSchema = z.object({ error: z.enum(bookingRefusals) })

export function overlaps(a: RoomSlot, b: RoomSlot): boolean {
  return Date.parse(a.startsAt) < Date.parse(b.endsAt) && Date.parse(a.endsAt) > Date.parse(b.startsAt)
}

export function withoutSlot(busy: readonly RoomSlot[], own: RoomSlot): RoomSlot[] {
  return busy.flatMap((slot) => {
    if (!overlaps(slot, own)) return [slot]
    const before = { startsAt: slot.startsAt, endsAt: own.startsAt }
    const after = { startsAt: own.endsAt, endsAt: slot.endsAt }
    return [before, after].filter((part) => Date.parse(part.startsAt) < Date.parse(part.endsAt))
  })
}

export function isBookableTime(slot: RoomSlot, now: Date, current?: RoomSlot): boolean {
  const startsAt = Date.parse(slot.startsAt)
  const endsAt = Date.parse(slot.endsAt)
  const length = (endsAt - startsAt) / minute
  if (length < minBookingMinutes || length > maxBookingMinutes) return false
  if (endsAt <= now.getTime()) return false
  if (startsAt > now.getTime() + bookingDaysAhead * 24 * 60 * minute) return false
  if (current && Date.parse(current.startsAt) === startsAt) return true
  return startsAt >= now.getTime() - lateStartMinutes * minute
}
