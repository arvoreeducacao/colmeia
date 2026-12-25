import { describe, expect, it } from 'vitest'
import { bookRoom, changeBooking, releaseBooking } from './rooms-api.js'

const booking = {
  id: 'abc',
  roomId: 'room',
  roomName: 'Favo',
  title: 'Planejamento',
  startsAt: '2026-12-15T14:00:00.000Z',
  endsAt: '2026-12-15T15:00:00.000Z',
  answer: 'accepted',
  url: null,
}
const request = { title: booking.title, startsAt: booking.startsAt, endsAt: booking.endsAt }

function answering(status: number, body?: unknown) {
  const calls: { path: string; method: string | undefined }[] = []
  const fetcher = async (path: string, init?: RequestInit) => {
    calls.push({ path, method: init?.method })
    return new Response(body === undefined ? null : JSON.stringify(body), { status })
  }
  return { calls, fetcher }
}

describe('room booking requests', () => {
  it('books, changes and releases on the paths of the server', async () => {
    const made = answering(201, { booking })
    expect(await bookRoom('room', request, made.fetcher)).toEqual({ status: 'booked', booking })
    const changed = answering(200, { booking })
    await changeBooking('abc', { title: 'Outra' }, changed.fetcher)
    const released = answering(204)
    expect(await releaseBooking('abc', released.fetcher)).toEqual({ status: 'released' })
    expect([...made.calls, ...changed.calls, ...released.calls]).toEqual([
      { path: '/api/org/office/rooms/room/bookings', method: 'POST' },
      { path: '/api/org/office/bookings/abc', method: 'PATCH' },
      { path: '/api/org/office/bookings/abc', method: 'DELETE' },
    ])
  })

  it('tells why the server refused', async () => {
    expect(await bookRoom('room', request, answering(409, { error: 'room_busy' }).fetcher)).toEqual({
      status: 'room_busy',
    })
  })

  it('never calls an unknown answer a booking', async () => {
    expect(await bookRoom('room', request, answering(201, {}).fetcher)).toEqual({ status: 'failed' })
    expect(await bookRoom('room', request, answering(500, 'oops').fetcher)).toEqual({ status: 'failed' })
    const offline = () => Promise.reject(new Error('offline'))
    expect(await releaseBooking('abc', offline)).toEqual({ status: 'failed' })
  })
})
