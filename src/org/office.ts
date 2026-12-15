import { z } from 'zod'
import type { Person, Team } from '../core/types.js'
import { isPresent } from './chart.js'

const box = { x: z.number(), y: z.number(), width: z.number().positive(), height: z.number().positive() }

export const roomSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  capacity: z.number().int().positive(),
  equipment: z.array(z.string()),
  ...box,
})
export type Room = z.infer<typeof roomSchema>

export const zoneKinds = [
  'kitchen',
  'reception',
  'elevators',
  'restrooms',
  'stairs',
  'booths',
  'entrance',
  'area',
] as const
export type ZoneKind = (typeof zoneKinds)[number]
export const zoneSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(zoneKinds),
  label: z.string().nullable(),
  ...box,
})
export type Zone = z.infer<typeof zoneSchema>

export const chairSides = ['up', 'down', 'left', 'right'] as const
export type ChairSide = (typeof chairSides)[number]

export const deskSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  note: z.string().nullable(),
  x: z.number(),
  y: z.number(),
  width: z.number().positive(),
  chair: z.enum(chairSides),
})
export type Desk = z.infer<typeof deskSchema>

export const islandSchema = z.object({ id: z.string().min(1), label: z.string(), desks: z.array(deskSchema) })
export type Island = z.infer<typeof islandSchema>

export const floorSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  width: z.number().positive(),
  height: z.number().positive(),
  rooms: z.array(roomSchema),
  zones: z.array(zoneSchema),
  islands: z.array(islandSchema),
})
export type Floor = z.infer<typeof floorSchema>

export type SeatAssignment = { deskId: string; personId: string }

export const seatedPersonSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  teamName: z.string().nullable(),
})
export type SeatedPerson = z.infer<typeof seatedPersonSchema>

export const mapDeskSchema = deskSchema.extend({
  person: seatedPersonSchema.nullable(),
  arriving: z.boolean(),
})
export type MapDesk = z.infer<typeof mapDeskSchema>

export const officeMapSchema = z.object({
  floors: z.array(
    floorSchema.extend({
      islands: z.array(islandSchema.extend({ desks: z.array(mapDeskSchema) })),
    }),
  ),
  seated: z.number().int().nonnegative(),
  headcount: z.number().int().nonnegative(),
})
export type OfficeMap = z.infer<typeof officeMapSchema>
export type MapFloor = OfficeMap['floors'][number]

export function isReservedDesk(desk: { note: string | null }): boolean {
  return Boolean(desk.note?.trim())
}

export function isFreeDesk(desk: MapDesk): boolean {
  return !desk.person && !desk.arriving && !isReservedDesk(desk)
}

export function deskOf(map: OfficeMap, personId: string): MapDesk | undefined {
  return map.floors
    .flatMap((floor) => floor.islands.flatMap((island) => island.desks))
    .find((desk) => desk.person?.id === personId)
}

export type OfficeMapInput = {
  floors: Floor[]
  assignments: SeatAssignment[]
  people: Person[]
  teams: Team[]
  today: string
}

export function buildOfficeMap({ floors, assignments, people, teams, today }: OfficeMapInput): OfficeMap {
  const present = new Map(
    people.filter((person) => isPresent(person, today)).map((person) => [person.id, person]),
  )
  const teamNames = new Map(teams.map((team) => [team.id, team.name]))
  const deskIds = new Set(
    floors.flatMap((floor) => floor.islands.flatMap((island) => island.desks.map((desk) => desk.id))),
  )
  const arriving = new Set(
    people.filter((person) => !present.has(person.id) && person.status !== 'offboarded').map(({ id }) => id),
  )
  const byDesk = new Map<string, SeatedPerson>()
  const heldDesks = new Set<string>()
  const seatedIds = new Set<string>()
  for (const { deskId, personId } of assignments) {
    if (arriving.has(personId)) heldDesks.add(deskId)
    const person = present.get(personId)
    if (!person || !deskIds.has(deskId) || byDesk.has(deskId) || seatedIds.has(personId)) continue
    byDesk.set(deskId, {
      id: person.id,
      name: person.name,
      teamName: person.teamId ? (teamNames.get(person.teamId) ?? null) : null,
    })
    seatedIds.add(personId)
  }
  return {
    floors: floors.map((floor) => ({
      ...floor,
      islands: floor.islands.map((island) => ({
        ...island,
        desks: island.desks.map((desk) => {
          const person = byDesk.get(desk.id) ?? null
          return { ...desk, person, arriving: !person && heldDesks.has(desk.id) }
        }),
      })),
    })),
    seated: seatedIds.size,
    headcount: present.size,
  }
}
