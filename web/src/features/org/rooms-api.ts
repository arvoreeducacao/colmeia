import type { z } from 'zod'
import {
  type BookingRefusal,
  type BookRoomRequest,
  bookingRefusalSchema,
  type ChangeBookingRequest,
  type RoomAgendas,
  type RoomBooking,
  roomAgendasSchema,
  roomBookingSchema,
  roomBookingsSchema,
} from '../../../../src/org/room-booking.js'
import { fetchJsonOr } from '../../api/fetch-json.js'
import { type OfficeFetcher, officeFetcher } from './office-fetcher.js'

const base = '/api/org/office'

export type BookingOutcome =
  { status: 'booked'; booking: RoomBooking } | { status: BookingRefusal | 'failed' }
export type ReleaseOutcome = { status: 'released' | BookingRefusal | 'failed' }

function read<Schema extends z.ZodType>(path: string, schema: Schema, signal: AbortSignal) {
  return fetchJsonOr(`${base}${path}`, schema, {
    signal,
    fallback: import.meta.env.DEV
      ? async () => {
          const { devOfficeRequest } = await import('./dev-office.js')
          return schema.parse(await (await devOfficeRequest(`/office${path}`)).json())
        }
      : undefined,
  })
}

export function loadRoomAgendas(signal: AbortSignal, date?: string): Promise<RoomAgendas> {
  return read(date ? `/rooms?date=${date}` : '/rooms', roomAgendasSchema, signal)
}

export async function loadMyBookings(signal: AbortSignal): Promise<RoomBooking[]> {
  return (await read('/bookings', roomBookingsSchema, signal)).bookings
}

async function send(
  fetcher: OfficeFetcher,
  method: string,
  path: string,
  body?: BookRoomRequest | ChangeBookingRequest,
): Promise<{ ok: boolean; body: unknown }> {
  const response = await fetcher(`${base}${path}`, {
    method,
    credentials: 'same-origin',
    headers: {
      accept: 'application/json',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { ok: response.ok, body: await response.json().catch(() => null) }
}

function refusalOf(body: unknown): BookingRefusal | 'failed' {
  const refusal = bookingRefusalSchema.safeParse(body)
  return refusal.success ? refusal.data.error : 'failed'
}

async function save(
  fetcher: OfficeFetcher,
  method: string,
  path: string,
  body: BookRoomRequest | ChangeBookingRequest,
): Promise<BookingOutcome> {
  try {
    const answer = await send(fetcher, method, path, body)
    if (!answer.ok) return { status: refusalOf(answer.body) }
    const booking = roomBookingSchema.safeParse((answer.body as { booking?: unknown } | null)?.booking)
    return booking.success ? { status: 'booked', booking: booking.data } : { status: 'failed' }
  } catch {
    return { status: 'failed' }
  }
}

export function bookRoom(roomId: string, request: BookRoomRequest, fetcher = officeFetcher) {
  return save(fetcher, 'POST', `/rooms/${encodeURIComponent(roomId)}/bookings`, request)
}

export function changeBooking(bookingId: string, request: ChangeBookingRequest, fetcher = officeFetcher) {
  return save(fetcher, 'PATCH', `/bookings/${encodeURIComponent(bookingId)}`, request)
}

export async function releaseBooking(bookingId: string, fetcher = officeFetcher): Promise<ReleaseOutcome> {
  try {
    const answer = await send(fetcher, 'DELETE', `/bookings/${encodeURIComponent(bookingId)}`)
    return { status: answer.ok ? 'released' : refusalOf(answer.body) }
  } catch {
    return { status: 'failed' }
  }
}
