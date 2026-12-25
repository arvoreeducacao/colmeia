import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  BookingRefusal,
  BookRoomRequest,
  ChangeBookingRequest,
  RoomAgendas,
  RoomBooking,
  RoomSlot,
} from '../../../../src/org/room-booking.js'
import { interpolate } from '../../i18n/format.js'
import { messages } from './messages.js'
import {
  extendedEnd,
  keepMove,
  type RecentMove,
  type RoomStates,
  roomStates,
  startOfMinute,
  whenLabel,
  withRecentMoves,
} from './room-agenda.js'
import {
  type BookingOutcome,
  bookRoom,
  changeBooking,
  loadMyBookings,
  loadRoomAgendas,
  type ReleaseOutcome,
  releaseBooking,
} from './rooms-api.js'

const text = messages.office.booking

const refreshMs = 60_000
const noticeMs = 8_000
const settleMs = 30_000

export type RoomsApi = {
  agendas: (signal: AbortSignal, date?: string) => Promise<RoomAgendas>
  mine: (signal: AbortSignal) => Promise<RoomBooking[]>
  book: (roomId: string, request: BookRoomRequest) => Promise<BookingOutcome>
  change: (bookingId: string, request: ChangeBookingRequest) => Promise<BookingOutcome>
  release: (bookingId: string) => Promise<ReleaseOutcome>
}

export const roomsApi: RoomsApi = {
  agendas: loadRoomAgendas,
  mine: loadMyBookings,
  book: bookRoom,
  change: changeBooking,
  release: releaseBooking,
}

export type RoomsNotice = { tone: 'success' | 'error'; message: string }

export type Rooms = {
  status: 'off' | 'loading' | 'ready' | 'failed'
  agendas: RoomAgendas | null
  states: RoomStates
  mine: RoomBooking[]
  now: Date
  busy: boolean
  notice: RoomsNotice | null
  loadDay: RoomsApi['agendas']
  book: (roomId: string, request: BookRoomRequest) => Promise<BookingOutcome>
  change: (booking: RoomBooking, request: ChangeBookingRequest) => Promise<BookingOutcome>
  extend: (booking: RoomBooking) => void
  release: (booking: RoomBooking) => Promise<boolean>
  announce: (status: BookingRefusal | 'failed') => void
  retry: () => void
  dismiss: () => void
}

export function refusalText(status: BookingRefusal | 'failed'): string {
  return text.refused[status]
}

function bookedText(booking: RoomBooking, now: Date, timeZone: string): string {
  const message = booking.answer === 'accepted' ? text.done.booked : text.done.waiting
  return interpolate(message, { room: booking.roomName, when: whenLabel(booking, now, timeZone) })
}

export function useRooms(enabled: boolean, api: RoomsApi = roomsApi): Rooms {
  const [data, setData] = useState<{ agendas: RoomAgendas; mine: RoomBooking[] } | null>(null)
  const [failed, setFailed] = useState(false)
  const [now, setNow] = useState(() => new Date())
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<RoomsNotice | null>(null)
  const [round, setRound] = useState(0)
  const working = useRef(false)
  const moves = useRef<RecentMove[]>([])
  const refresh = useCallback(() => setRound((current) => current + 1), [])
  const loadDay = useCallback<RoomsApi['agendas']>(
    async (signal, date) => withRecentMoves(await api.agendas(signal, date), moves.current, new Date()),
    [api],
  )
  const move = useCallback((roomId: string, freed: RoomSlot | null, taken: RoomSlot | null) => {
    const at = new Date()
    moves.current = keepMove(moves.current, { roomId, freed, taken, until: at.getTime() + settleMs }, at)
    setData(
      (current) => current && { ...current, agendas: withRecentMoves(current.agendas, moves.current, at) },
    )
  }, [])

  useEffect(() => {
    if (!enabled) return
    void round
    const controller = new AbortController()
    Promise.all([loadDay(controller.signal), api.mine(controller.signal)]).then(
      ([agendas, mine]) => {
        if (controller.signal.aborted) return
        setNow(new Date())
        setData({ agendas, mine })
        setFailed(false)
      },
      () => {
        if (!controller.signal.aborted) setFailed(true)
      },
    )
    return () => controller.abort()
  }, [enabled, api, loadDay, round])

  useEffect(() => {
    if (!enabled) return
    const wake = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    const timer = window.setInterval(wake, refreshMs)
    document.addEventListener('visibilitychange', wake)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [enabled, refresh])

  useEffect(() => {
    if (notice?.tone !== 'success') return
    const timer = window.setTimeout(() => setNotice(null), noticeMs)
    return () => window.clearTimeout(timer)
  }, [notice])

  const timeZone = data?.agendas.timeZone ?? 'America/Sao_Paulo'
  const announce = useCallback(
    (status: BookingRefusal | 'failed') => setNotice({ tone: 'error', message: refusalText(status) }),
    [],
  )
  const run = useCallback(
    async <T extends { status: string }>(act: () => Promise<T>): Promise<T | null> => {
      if (working.current) return null
      working.current = true
      setBusy(true)
      setNotice(null)
      try {
        return await act()
      } finally {
        working.current = false
        setBusy(false)
        refresh()
      }
    },
    [refresh],
  )
  const keep = useCallback((booking: RoomBooking) => {
    setData(
      (current) =>
        current && {
          ...current,
          mine: [...current.mine.filter((other) => other.id !== booking.id), booking].sort(
            (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt),
          ),
        },
    )
  }, [])
  const settle = useCallback(
    (outcome: BookingOutcome | null, before: RoomBooking | null = null): BookingOutcome => {
      if (!outcome) return { status: 'failed' }
      if (outcome.status === 'booked') {
        keep(outcome.booking)
        move(outcome.booking.roomId, before, outcome.booking)
        setNotice({ tone: 'success', message: bookedText(outcome.booking, new Date(), timeZone) })
      }
      return outcome
    },
    [keep, move, timeZone],
  )

  const book = useCallback<Rooms['book']>(
    async (roomId, request) => settle(await run(() => api.book(roomId, request))),
    [api, run, settle],
  )
  const change = useCallback<Rooms['change']>(
    async (booking, request) => settle(await run(() => api.change(booking.id, request)), booking),
    [api, run, settle],
  )
  const extend = useCallback(
    (booking: RoomBooking) => {
      void change(booking, { endsAt: extendedEnd(booking) }).then((outcome) => {
        if (outcome.status !== 'booked') announce(outcome.status)
      })
    },
    [change, announce],
  )
  const release = useCallback(
    async (booking: RoomBooking) => {
      const outcome = await run(() => api.release(booking.id))
      if (!outcome) return false
      if (outcome.status !== 'released' && outcome.status !== 'unknown_booking') {
        announce(outcome.status)
        return false
      }
      setData(
        (current) => current && { ...current, mine: current.mine.filter((other) => other.id !== booking.id) },
      )
      const left = startOfMinute(new Date())
      move(booking.roomId, { ...booking, startsAt: left > booking.startsAt ? left : booking.startsAt }, null)
      setNotice({ tone: 'success', message: interpolate(text.done.released, { room: booking.roomName }) })
      return true
    },
    [api, run, move, announce],
  )

  const states = useMemo(() => roomStates(data?.agendas ?? null, now), [data, now])
  const off = !enabled || (data !== null && data.agendas.rooms.length === 0)
  return {
    status: off ? 'off' : data ? 'ready' : failed ? 'failed' : 'loading',
    agendas: data?.agendas ?? null,
    states,
    mine: data?.mine ?? [],
    now,
    busy,
    notice,
    loadDay,
    book,
    change,
    extend,
    release,
    announce,
    retry: refresh,
    dismiss: useCallback(() => setNotice(null), []),
  }
}
