import { describe, expect, it } from 'vitest'
import type { RoomBooking, RoomSlot } from '../../../../src/org/room-booking.js'
import {
  type BookingForm,
  busyText,
  canExtend,
  dayStrip,
  firstConflict,
  formSlot,
  moveStart,
  nextFreeStart,
  quickChoices,
  roomState,
  roomStateLabel,
  suggestedForm,
  timeProblem,
  whenLabel,
} from './room-agenda.js'

const zone = 'America/Sao_Paulo'
const at = (time: string, date = '2026-12-15') => new Date(`${date}T${time}:00-03:00`)
const slot = (from: string, to: string, date?: string): RoomSlot => ({
  startsAt: at(from, date).toISOString(),
  endsAt: at(to, date).toISOString(),
})
const booking = (own: RoomSlot): RoomBooking => ({
  ...own,
  id: 'abc',
  roomId: 'room',
  roomName: 'Favo',
  title: 'Planejamento',
  answer: 'accepted',
  url: null,
})
const form = (patch: Partial<BookingForm> = {}): BookingForm => ({
  title: 'Reunião',
  date: '2026-12-15',
  from: '14:00',
  to: '15:00',
  ...patch,
})

describe('what a room says now', () => {
  const labelAt = (time: string, busy: RoomSlot[] | null) =>
    roomStateLabel(roomState({ busy }, at(time)), zone)

  it('is free until the next meeting, or for the rest of the day', () => {
    expect(labelAt('10:00', [slot('11:00', '12:00')])).toBe('livre até 11:00')
    expect(labelAt('12:00', [slot('11:00', '12:00')])).toBe('livre o resto do dia')
  })

  it('stays busy through meetings that touch each other', () => {
    const busy = [slot('12:00', '13:00'), slot('11:00', '12:00'), slot('14:00', '15:00')]
    expect(labelAt('11:30', busy)).toBe('ocupada até 13:00')
  })

  it('never calls a room free when its agenda did not answer', () => {
    expect(labelAt('10:00', null)).toBe('agenda sem resposta')
  })
})

describe('using a room now', () => {
  const minutesAt = (time: string, busy: RoomSlot[]) =>
    quickChoices(roomState({ busy }, at(time)), at(time)).map((choice) => choice.minutes)

  it('offers only what fits before the next meeting', () => {
    expect(minutesAt('10:00', [])).toEqual([15, 30, 60])
    expect(minutesAt('10:20', [slot('11:00', '12:00')])).toEqual([15, 30])
    expect(minutesAt('10:50', [slot('11:00', '12:00')])).toEqual([null])
    expect(minutesAt('10:57', [slot('11:00', '12:00')])).toEqual([])
    expect(minutesAt('11:10', [slot('11:00', '12:00')])).toEqual([])
  })

  it('stretches a meeting only while the room is free after it', () => {
    const own = booking(slot('10:00', '11:00'))
    expect(canExtend(own, [slot('10:00', '11:00')])).toBe(true)
    expect(canExtend(own, [slot('10:00', '11:00'), slot('11:10', '12:00')])).toBe(false)
    expect(canExtend(own, null)).toBe(false)
    expect(canExtend(booking(slot('10:00', '14:00')), [])).toBe(false)
  })
})

describe('choosing a time', () => {
  it('starts from the next quarter of an hour the room has free', () => {
    expect(suggestedForm({ busy: [] }, at('10:07'), zone)).toMatchObject({ from: '10:15', to: '10:45' })
    expect(suggestedForm({ busy: [slot('10:00', '12:00')] }, at('10:07'), zone)).toMatchObject({
      date: '2026-12-15',
      from: '12:00',
      to: '12:30',
    })
  })

  it('moves the end together with the start', () => {
    expect(moveStart(form(), '16:30')).toMatchObject({ from: '16:30', to: '17:30' })
    expect(moveStart(form(), '23:30')).toMatchObject({ from: '23:30', to: '15:00' })
    expect(moveStart(form(), null)).toMatchObject({ from: null, to: '15:00' })
  })

  it.each([
    [form({ to: null }), 'missing'],
    [form({ to: '13:00' }), 'backwards'],
    [form({ to: '14:03' }), 'tooShort'],
    [form({ to: '18:30' }), 'tooLong'],
    [form({ from: '08:00', to: '09:00' }), 'past'],
    [form({ from: '09:30', to: '11:00' }), 'past'],
    [form(), null],
  ])('checks the time before asking the calendar (%#)', (value, problem) => {
    expect(timeProblem(value, zone, at('10:00'))).toBe(problem)
  })

  it('lets a running meeting keep its start', () => {
    const running = form({ from: '09:30', to: '10:45' })
    expect(timeProblem(running, zone, at('10:00'), slot('09:30', '10:30'))).toBeNull()
  })

  it('finds the meeting in the way and the next time that fits', () => {
    const wanted = formSlot(form(), zone) as RoomSlot
    const busy = [slot('14:30', '15:00'), slot('15:30', '16:00')]
    expect(firstConflict(busy, wanted)).toEqual(slot('14:30', '15:00'))
    expect(nextFreeStart(busy, wanted)).toBe(at('16:00').toISOString())
    expect(firstConflict([slot('15:00', '16:00')], wanted)).toBeNull()
  })
})

describe('the day in words and in the strip', () => {
  it('says when a booking is', () => {
    const now = at('10:00')
    expect(whenLabel(slot('09:30', '10:30'), now, zone)).toBe('agora, até 10:30')
    expect(whenLabel(slot('14:00', '15:00'), now, zone)).toBe('hoje, das 14:00 às 15:00')
    expect(whenLabel(slot('14:00', '15:00', '2026-12-16'), now, zone)).toBe('amanhã, das 14:00 às 15:00')
    expect(whenLabel(slot('14:00', '15:00', '2026-12-18'), now, zone)).toBe(
      'sexta-feira, 18 de dezembro, das 14:00 às 15:00',
    )
  })

  it('lists the busy times', () => {
    expect(busyText([], zone)).toBe('Livre o dia todo.')
    expect(busyText([slot('14:00', '15:00'), slot('09:00', '10:00')], zone)).toBe(
      'Ocupada das 09:00 às 10:00 e das 14:00 às 15:00.',
    )
  })

  it('grows the strip to hold a meeting late in the day', () => {
    const usual = dayStrip([slot('14:00', '15:00')], null, '2026-12-15', zone)
    expect(usual.busy[0]?.left).toBeCloseTo(50)
    const late = dayStrip([], slot('22:00', '23:00'), '2026-12-15', zone)
    expect((late.chosen?.left ?? 0) + (late.chosen?.width ?? 0)).toBeCloseTo(100)
  })
})
