import type { MapDesk, MapFloor, OfficeMap, Room, SeatedPerson } from '../../../../src/org/office.js'
import { normalize } from './search.js'

export type OfficeSelection = { kind: 'desk' | 'room'; id: string }

export type OfficeResult =
  | { kind: 'person'; floor: MapFloor; desk: MapDesk; person: SeatedPerson }
  | { kind: 'room'; floor: MapFloor; room: Room }

const collator = new Intl.Collator('pt-BR')

function seatedDesks(map: OfficeMap): { floor: MapFloor; desk: MapDesk; person: SeatedPerson }[] {
  return map.floors.flatMap((floor) =>
    floor.islands.flatMap((island) =>
      island.desks.flatMap((desk) => (desk.person ? [{ floor, desk, person: desk.person }] : [])),
    ),
  )
}

export function searchOffice(map: OfficeMap, query: string): OfficeResult[] {
  const wanted = normalize(query)
  if (!wanted) return []
  const people: OfficeResult[] = seatedDesks(map)
    .filter(({ person }) =>
      [person.name, person.teamName ?? ''].some((field) => normalize(field).includes(wanted)),
    )
    .sort((a, b) => collator.compare(a.person.name, b.person.name))
    .map((seat) => ({ kind: 'person', ...seat }))
  const rooms: OfficeResult[] = map.floors
    .flatMap((floor) => floor.rooms.map((room) => ({ floor, room })))
    .filter(({ room }) => normalize(room.name).includes(wanted))
    .sort((a, b) => collator.compare(a.room.name, b.room.name))
    .map((match) => ({ kind: 'room', ...match }))
  return [...people, ...rooms]
}

export function findSeat(map: OfficeMap, personId: string): { floor: MapFloor; desk: MapDesk } | undefined {
  return seatedDesks(map).find(({ person }) => person.id === personId)
}

export function findRoom(map: OfficeMap, roomId: string | null): { floor: MapFloor; room: Room } | undefined {
  for (const floor of map.floors) {
    const room = floor.rooms.find((candidate) => candidate.id === roomId)
    if (room) return { floor, room }
  }
  return undefined
}

export function floorStats(floor: MapFloor): { desks: number; taken: number } {
  const desks = floor.islands.flatMap((island) => island.desks)
  return { desks: desks.length, taken: desks.filter((desk) => desk.person).length }
}
