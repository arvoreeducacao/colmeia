import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { exampleOrg } from '../../../../src/org/fixtures.js'
import { buildOfficeMap } from '../../../../src/org/office.js'
import { exampleAssignments, exampleFloors, exampleRoomId } from '../../../../src/org/office-fixtures.js'
import type { RoomBooking, RoomHolder, RoomSlot } from '../../../../src/org/room-booking.js'
import { FloorPlan } from './floor-plan.js'
import { MyBookings } from './my-bookings.js'
import { roomAt } from './office-3d.js'
import { OfficeContent } from './office-page.js'
import { roomStates } from './room-agenda.js'
import { RoomBookingForm } from './room-booking-dialog.js'
import { RoomCard } from './room-card.js'
import type { Rooms } from './use-rooms.js'

const map = buildOfficeMap({
  floors: exampleFloors,
  assignments: exampleAssignments,
  people: exampleOrg.people,
  teams: exampleOrg.teams,
  today: '2026-12-15',
})
const floor = map.floors[1]
const room = floor?.rooms[0]
if (!floor || !room) throw new Error('example office needs a room on the second floor')

const now = new Date('2026-12-15T13:00:00.000Z')
const running: RoomSlot = { startsAt: '2026-12-15T12:30:00.000Z', endsAt: '2026-12-15T13:30:00.000Z' }
const mine: RoomBooking = {
  ...running,
  id: 'abc',
  roomId: room.id,
  roomName: room.name,
  title: 'Planejamento',
  answer: 'accepted',
  url: 'https://www.google.com/calendar/event?eid=abc',
}

const nina = { id: 'nina', name: 'Nina Duarte' }
const later: RoomSlot = { startsAt: '2026-12-15T17:00:00.000Z', endsAt: '2026-12-15T18:00:00.000Z' }

function roomsWith(busy: RoomSlot[] | null, extra: Partial<Rooms> = {}, holders: RoomHolder[] = []): Rooms {
  const agendas = {
    date: '2026-12-15',
    timeZone: 'America/Sao_Paulo',
    rooms: [
      {
        roomId: room?.id ?? '',
        busy,
        holders,
        calendarUrl: 'https://calendar.google.com/calendar/embed?src=a',
      },
    ],
  }
  const failed = async () => ({ status: 'failed' as const })
  return {
    status: 'ready',
    agendas,
    states: roomStates(agendas, now),
    mine: [],
    now,
    busy: false,
    notice: null,
    loadDay: async () => agendas,
    book: failed,
    change: failed,
    extend: () => {},
    release: async () => false,
    announce: () => {},
    retry: () => {},
    dismiss: () => {},
    ...extra,
  }
}

const card = (rooms: Rooms) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <RoomCard floor={floor} room={room} rooms={rooms} onBook={() => {}} onClose={() => {}} />
    </MemoryRouter>,
  )

describe('room card', () => {
  it('offers a free room now or later', () => {
    const html = card(roomsWith([]))
    expect(html).toContain('Livre o resto do dia')
    expect(html).toContain('30 min')
    expect(html).toContain('>Reservar<')
    expect(html).not.toContain('Ver quem reservou')
  })

  it('points to the agenda of a busy room and to another time', () => {
    const html = card(roomsWith([running]))
    expect(html).toContain('Ocupada até 10:30')
    expect(html).toContain('Reservar outro horário')
    expect(html).toContain('Ver quem reservou')
    expect(html).not.toContain('Usar agora')
  })

  it('shows who booked the room, now and later, instead of the way to the agenda', () => {
    const html = card(
      roomsWith([running, later], {}, [
        { ...later, person: { id: 'hugo', name: 'Hugo Sampaio' } },
        { ...running, person: nina },
      ]),
    )
    expect(html).toMatch(/Nina Duarte<\/a><small>agora, até 10:30<[\s\S]*Hugo Sampaio<\/a><small>das 14:00/)
    expect(html).toContain('src="/api/people/nina/photo"')
    expect(html).toContain('href="/people/nina"')
    expect(html).not.toContain('Ver quem reservou')
  })

  it('does not repeat the booking of the viewer among the others', () => {
    const html = card(roomsWith([running], { mine: [mine] }, [{ ...running, person: nina }]))
    expect(html).not.toContain('Nina Duarte')
  })

  it('lets the person who is in the room stay longer or leave', () => {
    const html = card(roomsWith([running], { mine: [mine] }))
    expect(html).toContain('Sua reserva, até 10:30')
    expect(html).toContain('Mais 15 min')
    expect(html).toContain('Liberar sala')
    expect(html).toContain('Convidar pessoas')
  })

  it('does not offer a room without a calendar', () => {
    const html = card(roomsWith([], { agendas: null, states: new Map() }))
    expect(html).toContain('Esta sala ainda não aceita reserva por aqui.')
    expect(html).not.toContain('>Reservar<')
  })

  it('offers a new try when the agendas do not load', () => {
    const html = card(roomsWith([], { status: 'failed', agendas: null, states: new Map() }))
    expect(html).toContain('Não conseguimos ver a agenda desta sala agora.')
    expect(html).toContain('Tentar de novo')
  })
})

describe('my bookings', () => {
  const list = (rooms: Rooms) =>
    renderToStaticMarkup(<MyBookings rooms={rooms} onShow={() => {}} onChange={() => {}} />)

  it('names the room and the time in every action', () => {
    const html = list(roomsWith([], { mine: [mine, { ...mine, ...later, id: 'later' }] }))
    expect(html).toContain('agora, até 10:30')
    expect(html).toContain('aria-label="Liberar a sala Favo agora"')
    expect(html).toContain('aria-label="Cancelar a reserva da sala Favo, hoje, das 14:00 às 15:00"')
  })

  it('warns when the room said no', () => {
    expect(list(roomsWith([], { mine: [{ ...mine, answer: 'declined' }] }))).toContain(
      'A sala recusou este horário. Escolha outro.',
    )
  })

  it('stays away while no room can be booked', () => {
    expect(list(roomsWith([], { status: 'off' }))).toBe('')
  })
})

describe('booking form', () => {
  it('opens with a time that is free and with the booking being changed', () => {
    const target = { roomId: room.id, roomName: room.name, details: '' }
    const fresh = renderToStaticMarkup(
      <RoomBookingForm target={target} rooms={roomsWith([running])} onClose={() => {}} />,
    )
    expect(fresh).toContain('value="10:30"')
    expect(fresh).toContain('value="11:00"')
    const edit = renderToStaticMarkup(
      <RoomBookingForm
        target={{ ...target, booking: mine }}
        rooms={roomsWith([running], { mine: [mine] })}
        onClose={() => {}}
      />,
    )
    expect(edit).toContain('value="Planejamento"')
    expect(edit).toContain('value="09:30"')
    expect(edit).toContain('>Salvar<')
  })
})

describe('rooms on the plan', () => {
  it('shows the state of the room and lets it be picked', () => {
    const { states } = roomsWith([running])
    const html = renderToStaticMarkup(
      <FloorPlan
        floor={floor}
        selection={null}
        picking={{ onPick: () => {}, onPickRoom: () => {}, rooms: states }}
      />,
    )
    expect(html).toContain('>ocupada até 10:30</text>')
    expect(html).toContain('aria-label="Sala Favo, 7 lugares, ocupada até 10:30"')
  })

  it('sits who booked at the table of the room', () => {
    const { states } = roomsWith([running], {}, [{ ...running, person: nina }])
    const html = renderToStaticMarkup(
      <FloorPlan
        floor={floor}
        selection={null}
        picking={{ onPick: () => {}, onPickRoom: () => {}, rooms: states }}
      />,
    )
    expect(html).toContain('href="/api/people/nina/photo"')
    expect(html).toContain('>Nina</text>')
    expect(html).toContain('aria-label="Sala Favo, 7 lugares, ocupada até 10:30, Nina Duarte"')
  })

  it('finds the room under a point of the floor', () => {
    expect(roomAt(floor.rooms, { x: room.x + 5, y: room.y + 5 })?.name).toBe('Favo')
    expect(roomAt(floor.rooms, { x: 600, y: 600 })).toBeUndefined()
    expect(roomAt(floor.rooms, null)).toBeUndefined()
  })

  it('opens on the room of a link', () => {
    const html = (path: string) =>
      renderToStaticMarkup(
        <MemoryRouter initialEntries={[path]}>
          <OfficeContent map={map} />
        </MemoryRouter>,
      )
    expect(html(`/office?room=${exampleRoomId(4, 4)}`)).toContain('Planta do 4º andar')
    expect(html(`/office?room=${exampleRoomId(4, 4)}`)).toMatch(/room-card[\s\S]*Jardim/)
    expect(html('/office?room=unknown')).not.toContain('room-card')
  })
})
