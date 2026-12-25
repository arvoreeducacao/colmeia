import { z } from 'zod'
import type { Role } from '../core/types.js'
import type { ChairSide, Desk, Floor, Island, SeatAssignment } from './office.js'
import { zoneKinds } from './office.js'

export const planEditorRoles: readonly Role[] = ['people_team', 'admin']

export function canEditOfficePlan(roles: readonly Role[]): boolean {
  return roles.some((role) => planEditorRoles.includes(role))
}

export const maxIslandRows = 6
export const maxIslandColumns = 12
export const headRow = -1
export const deskPitch = { x: 50, y: 36 }
export const deskSize = { width: 46, height: 32 }

const entityId = z.uuid()
const coordinate = z.number().int().min(0).max(5000)
const length = z.number().int().min(1).max(5000)
const box = { x: coordinate, y: coordinate, width: length, height: length }

export const roomCalendarIdSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .regex(/^[a-z0-9._-]+@resource\.calendar\.google\.com$/)

export const planRoomSchema = z.object({
  id: entityId,
  name: z.string().trim().min(1).max(60),
  capacity: z.number().int().min(1).max(500),
  equipment: z.array(z.string().trim().min(1).max(40)).max(12),
  calendarId: roomCalendarIdSchema.nullable().default(null),
  ...box,
})
export type PlanRoom = z.infer<typeof planRoomSchema>

export const planZoneSchema = z.object({
  id: entityId,
  kind: z.enum(zoneKinds),
  label: z.string().trim().max(60).nullable(),
  ...box,
})
export type PlanZone = z.infer<typeof planZoneSchema>

export const planDeskSchema = z.object({
  id: entityId,
  row: z
    .number()
    .int()
    .min(headRow)
    .max(maxIslandRows - 1),
  column: z
    .number()
    .int()
    .min(0)
    .max(maxIslandColumns - 1),
  label: z.string().trim().min(1).max(12),
  note: z.string().trim().max(40).nullable(),
  personId: z.uuid().nullable(),
})
export type PlanDesk = z.infer<typeof planDeskSchema>

export const planIslandSchema = z.object({
  id: entityId,
  label: z.string().trim().max(60),
  x: coordinate,
  y: coordinate,
  rows: z.number().int().min(1).max(maxIslandRows),
  columns: z.number().int().min(1).max(maxIslandColumns),
  headDesk: z.boolean(),
  desks: z.array(planDeskSchema).max(maxIslandRows * maxIslandColumns + 1),
})
export type PlanIsland = z.infer<typeof planIslandSchema>

export const planFloorSchema = z.object({
  id: entityId,
  name: z.string().trim().min(1).max(60),
  width: z.number().int().min(200).max(5000),
  height: z.number().int().min(200).max(5000),
  rooms: z.array(planRoomSchema).max(60),
  zones: z.array(planZoneSchema).max(60),
  islands: z.array(planIslandSchema).max(80),
})
export type PlanFloor = z.infer<typeof planFloorSchema>

const planShape = z.object({
  revision: z.number().int().min(0),
  floors: z.array(planFloorSchema).max(20),
})
export type OfficePlan = z.infer<typeof planShape>

export type PlanProblem =
  | 'duplicate_id'
  | 'desk_outside_island'
  | 'two_desks_in_one_place'
  | 'person_at_two_desks'
  | 'calendar_at_two_rooms'

export function findPlanProblems(plan: OfficePlan): { problem: PlanProblem; path: (string | number)[] }[] {
  const problems: { problem: PlanProblem; path: (string | number)[] }[] = []
  const ids = new Set<string>()
  const seated = new Set<string>()
  const calendars = new Set<string>()
  const claim = (id: string, path: (string | number)[]) => {
    if (ids.has(id)) problems.push({ problem: 'duplicate_id', path })
    ids.add(id)
  }
  plan.floors.forEach((floor, floorIndex) => {
    const at = ['floors', floorIndex]
    claim(floor.id, [...at, 'id'])
    floor.rooms.forEach((room, index) => {
      claim(room.id, [...at, 'rooms', index, 'id'])
      if (!room.calendarId) return
      if (calendars.has(room.calendarId))
        problems.push({ problem: 'calendar_at_two_rooms', path: [...at, 'rooms', index, 'calendarId'] })
      calendars.add(room.calendarId)
    })
    floor.zones.forEach((zone, index) => {
      claim(zone.id, [...at, 'zones', index, 'id'])
    })
    floor.islands.forEach((island, islandIndex) => {
      const islandAt = [...at, 'islands', islandIndex]
      claim(island.id, [...islandAt, 'id'])
      const cells = new Set<string>()
      island.desks.forEach((desk, deskIndex) => {
        const deskAt = [...islandAt, 'desks', deskIndex]
        claim(desk.id, [...deskAt, 'id'])
        const inside =
          desk.row === headRow
            ? island.headDesk && desk.column === 0
            : desk.row < island.rows && desk.column < island.columns
        if (!inside) problems.push({ problem: 'desk_outside_island', path: deskAt })
        const cell = `${desk.row}:${desk.column}`
        if (cells.has(cell)) problems.push({ problem: 'two_desks_in_one_place', path: deskAt })
        cells.add(cell)
        if (desk.personId) {
          if (seated.has(desk.personId))
            problems.push({ problem: 'person_at_two_desks', path: [...deskAt, 'personId'] })
          seated.add(desk.personId)
        }
      })
    })
  })
  return problems
}

export const officePlanSchema = planShape.superRefine((plan, context) => {
  for (const { problem, path } of findPlanProblems(plan)) {
    context.addIssue({ code: 'custom', message: problem, path })
  }
})

export const emptyOfficePlan: OfficePlan = { revision: 0, floors: [] }

export function seatedPersonIds(plan: OfficePlan): string[] {
  return plan.floors.flatMap((floor) =>
    floor.islands.flatMap((island) => island.desks.flatMap((desk) => (desk.personId ? [desk.personId] : []))),
  )
}

export function islandWidth(island: Pick<PlanIsland, 'columns'>): number {
  return island.columns * deskPitch.x - (deskPitch.x - deskSize.width)
}

export function islandHeight(island: Pick<PlanIsland, 'rows' | 'headDesk'>): number {
  return (island.rows + (island.headDesk ? 1 : 0)) * deskPitch.y - (deskPitch.y - deskSize.height)
}

type IslandGrid = Pick<PlanIsland, 'x' | 'y' | 'rows' | 'columns' | 'headDesk'>
type GridCell = Pick<PlanDesk, 'row' | 'column'>

function chairSide(island: IslandGrid, desk: GridCell): ChairSide {
  if (desk.row === headRow) return 'up'
  if (island.rows === 1) return 'down'
  if (island.columns <= 2 && island.rows > 2) return desk.column === 0 ? 'left' : 'right'
  return desk.row === 0 ? 'up' : 'down'
}

export function placeDesk(island: IslandGrid, desk: GridCell): Omit<Desk, 'id' | 'label' | 'note'> {
  if (desk.row === headRow) {
    const width = island.columns > 1 ? deskPitch.x + deskSize.width : deskSize.width
    return { x: island.x + (islandWidth(island) - width) / 2, y: island.y, width, chair: 'up' }
  }
  return {
    x: island.x + desk.column * deskPitch.x,
    y: island.y + (island.headDesk ? deskPitch.y : 0) + desk.row * deskPitch.y,
    width: deskSize.width,
    chair: chairSide(island, desk),
  }
}

const byPlace = (a: PlanDesk, b: PlanDesk) => a.row - b.row || a.column - b.column

export function layoutPlan(plan: Pick<OfficePlan, 'floors'>): {
  floors: Floor[]
  assignments: SeatAssignment[]
} {
  const assignments: SeatAssignment[] = []
  const floors = plan.floors.map(
    (floor): Floor => ({
      id: floor.id,
      name: floor.name,
      width: floor.width,
      height: floor.height,
      rooms: floor.rooms.map(({ id, name, capacity, equipment, x, y, width, height }) => ({
        id,
        name,
        capacity,
        equipment,
        x,
        y,
        width,
        height,
      })),
      zones: floor.zones.map(({ id, kind, label, x, y, width, height }) => ({
        id,
        kind,
        label,
        x,
        y,
        width,
        height,
      })),
      islands: floor.islands.map(
        (island): Island => ({
          id: island.id,
          label: island.label,
          desks: [...island.desks].sort(byPlace).map((desk): Desk => {
            if (desk.personId) assignments.push({ deskId: desk.id, personId: desk.personId })
            return { id: desk.id, label: desk.label, note: desk.note, ...placeDesk(island, desk) }
          }),
        }),
      ),
    }),
  )
  return { floors, assignments }
}
