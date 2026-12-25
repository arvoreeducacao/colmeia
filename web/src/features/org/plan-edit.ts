import type { MapFloor, ZoneKind } from '../../../../src/org/office.js'
import {
  headRow,
  islandHeight,
  islandWidth,
  layoutPlan,
  maxIslandColumns,
  maxIslandRows,
  type OfficePlan,
  type PlanDesk,
  type PlanFloor,
  type PlanIsland,
  type PlanRoom,
  type PlanZone,
} from '../../../../src/org/plan.js'

export type NewId = () => string

export const randomId: NewId = () => crypto.randomUUID()

export type IslandShape = Pick<PlanIsland, 'rows' | 'columns' | 'headDesk'>

export type DeskPlace = { floor: PlanFloor; island: PlanIsland; desk: PlanDesk }

const snap = 10

const clamp = (value: number, low: number, high: number) => Math.round(Math.min(Math.max(value, low), high))

function mapFloors(plan: OfficePlan, change: (floor: PlanFloor) => PlanFloor): OfficePlan {
  return { ...plan, floors: plan.floors.map(change) }
}

function mapFloor(plan: OfficePlan, floorId: string, change: (floor: PlanFloor) => PlanFloor): OfficePlan {
  return mapFloors(plan, (floor) => (floor.id === floorId ? change(floor) : floor))
}

function mapIslands(
  plan: OfficePlan,
  change: (island: PlanIsland, floor: PlanFloor) => PlanIsland,
): OfficePlan {
  return mapFloors(plan, (floor) => ({
    ...floor,
    islands: floor.islands.map((island) => change(island, floor)),
  }))
}

function mapDesks(plan: OfficePlan, change: (desk: PlanDesk) => PlanDesk): OfficePlan {
  return mapIslands(plan, (island) => ({ ...island, desks: island.desks.map(change) }))
}

export function allDesks(plan: OfficePlan): DeskPlace[] {
  return plan.floors.flatMap((floor) =>
    floor.islands.flatMap((island) => island.desks.map((desk) => ({ floor, island, desk }))),
  )
}

export function findDesk(plan: OfficePlan, deskId: string): DeskPlace | undefined {
  return allDesks(plan).find((place) => place.desk.id === deskId)
}

export function seatOf(plan: OfficePlan, personId: string): DeskPlace | undefined {
  return allDesks(plan).find((place) => place.desk.personId === personId)
}

export function findIsland(
  plan: OfficePlan,
  islandId: string,
): { floor: PlanFloor; island: PlanIsland } | undefined {
  for (const floor of plan.floors) {
    const island = floor.islands.find((candidate) => candidate.id === islandId)
    if (island) return { floor, island }
  }
  return undefined
}

export function seatedCount(island: PlanIsland): number {
  return island.desks.filter((desk) => desk.personId).length
}

export function floorSeatedCount(floor: PlanFloor): number {
  return floor.islands.reduce((total, island) => total + seatedCount(island), 0)
}

export function nextDeskNumber(floor: PlanFloor): number {
  const numbers = floor.islands.flatMap((island) =>
    island.desks.map((desk) => Number.parseInt(desk.label, 10)).filter(Number.isFinite),
  )
  return numbers.length > 0 ? Math.max(...numbers) + 1 : 1
}

export function islandCells(shape: IslandShape): { row: number; column: number }[] {
  const cells = shape.headDesk ? [{ row: headRow, column: 0 }] : []
  for (let row = 0; row < shape.rows; row += 1) {
    for (let column = 0; column < shape.columns; column += 1) cells.push({ row, column })
  }
  return cells
}

export function addFloor(
  plan: OfficePlan,
  name: string,
  newId: NewId = randomId,
): { plan: OfficePlan; floorId: string } {
  const floorId = newId()
  const floor: PlanFloor = { id: floorId, name, width: 1200, height: 640, rooms: [], zones: [], islands: [] }
  return { plan: { ...plan, floors: [...plan.floors, floor] }, floorId }
}

export function updateFloor(
  plan: OfficePlan,
  floorId: string,
  patch: Partial<Pick<PlanFloor, 'name' | 'width' | 'height'>>,
): OfficePlan {
  return mapFloor(plan, floorId, (floor) => ({ ...floor, ...patch }))
}

export function removeFloor(plan: OfficePlan, floorId: string): OfficePlan {
  return { ...plan, floors: plan.floors.filter((floor) => floor.id !== floorId) }
}

export function moveFloor(plan: OfficePlan, floorId: string, step: -1 | 1): OfficePlan {
  const index = plan.floors.findIndex((floor) => floor.id === floorId)
  const target = index + step
  if (index < 0 || target < 0 || target >= plan.floors.length) return plan
  const floors = [...plan.floors]
  const [floor] = floors.splice(index, 1)
  if (floor) floors.splice(target, 0, floor)
  return { ...plan, floors }
}

export function addIsland(
  plan: OfficePlan,
  floorId: string,
  shape: IslandShape,
  newId: NewId = randomId,
): { plan: OfficePlan; islandId: string } {
  const islandId = newId()
  const next = mapFloor(plan, floorId, (floor) => {
    let number = nextDeskNumber(floor)
    const desks = islandCells(shape).map(
      ({ row, column }): PlanDesk => ({
        id: newId(),
        row,
        column,
        label: String(number++),
        note: null,
        personId: null,
      }),
    )
    const offset = (floor.islands.length % 6) * snap * 2
    const island: PlanIsland = { id: islandId, label: '', x: 60 + offset, y: 80 + offset, ...shape, desks }
    return { ...floor, islands: [...floor.islands, island] }
  })
  return { plan: next, islandId }
}

export function updateIsland(
  plan: OfficePlan,
  islandId: string,
  patch: Partial<Pick<PlanIsland, 'label'>>,
): OfficePlan {
  return mapIslands(plan, (island) => (island.id === islandId ? { ...island, ...patch } : island))
}

export function moveIsland(plan: OfficePlan, islandId: string, x: number, y: number): OfficePlan {
  return mapIslands(plan, (island, floor) =>
    island.id === islandId
      ? {
          ...island,
          x: clamp(x, 0, floor.width - islandWidth(island)),
          y: clamp(y, 0, floor.height - islandHeight(island)),
        }
      : island,
  )
}

export function reshapeIsland(
  plan: OfficePlan,
  islandId: string,
  shape: IslandShape,
  newId: NewId = randomId,
): OfficePlan {
  return mapFloors(plan, (floor) => {
    if (!floor.islands.some((island) => island.id === islandId)) return floor
    let number = nextDeskNumber(floor)
    return {
      ...floor,
      islands: floor.islands.map((island) => {
        if (island.id !== islandId) return island
        const kept = new Map(island.desks.map((desk) => [`${desk.row}:${desk.column}`, desk]))
        const desks = islandCells(shape).map(
          ({ row, column }): PlanDesk =>
            kept.get(`${row}:${column}`) ?? {
              id: newId(),
              row,
              column,
              label: String(number++),
              note: null,
              personId: null,
            },
        )
        return { ...island, ...shape, desks }
      }),
    }
  })
}

export function seatsLostByReshape(island: PlanIsland, shape: IslandShape): PlanDesk[] {
  const cells = new Set(islandCells(shape).map(({ row, column }) => `${row}:${column}`))
  return island.desks.filter((desk) => desk.personId && !cells.has(`${desk.row}:${desk.column}`))
}

export function removeIsland(plan: OfficePlan, islandId: string): OfficePlan {
  return mapFloors(plan, (floor) => ({
    ...floor,
    islands: floor.islands.filter((island) => island.id !== islandId),
  }))
}

export function updateDesk(
  plan: OfficePlan,
  deskId: string,
  patch: Partial<Pick<PlanDesk, 'label' | 'note'>>,
): OfficePlan {
  return mapDesks(plan, (desk) => (desk.id === deskId ? { ...desk, ...patch } : desk))
}

export function seatPerson(plan: OfficePlan, deskId: string, personId: string | null): OfficePlan {
  return mapDesks(plan, (desk) => {
    if (desk.id === deskId) return { ...desk, personId }
    if (personId && desk.personId === personId) return { ...desk, personId: null }
    return desk
  })
}

export function addRoom(
  plan: OfficePlan,
  floorId: string,
  name: string,
  newId: NewId = randomId,
): { plan: OfficePlan; roomId: string } {
  const roomId = newId()
  const room: PlanRoom = {
    id: roomId,
    name,
    capacity: 6,
    equipment: [],
    calendarId: null,
    x: 40,
    y: 40,
    width: 200,
    height: 140,
  }
  return { plan: mapFloor(plan, floorId, (floor) => ({ ...floor, rooms: [...floor.rooms, room] })), roomId }
}

export function updateRoom(
  plan: OfficePlan,
  roomId: string,
  patch: Partial<Pick<PlanRoom, 'name' | 'capacity' | 'equipment' | 'calendarId' | 'width' | 'height'>>,
): OfficePlan {
  return mapFloors(plan, (floor) => ({
    ...floor,
    rooms: floor.rooms.map((room) => (room.id === roomId ? fitBox({ ...room, ...patch }, floor) : room)),
  }))
}

export function removeRoom(plan: OfficePlan, roomId: string): OfficePlan {
  return mapFloors(plan, (floor) => ({ ...floor, rooms: floor.rooms.filter((room) => room.id !== roomId) }))
}

const zoneSizes: Record<ZoneKind, { width: number; height: number }> = {
  kitchen: { width: 260, height: 220 },
  reception: { width: 140, height: 48 },
  elevators: { width: 108, height: 64 },
  restrooms: { width: 108, height: 86 },
  stairs: { width: 52, height: 88 },
  booths: { width: 126, height: 64 },
  entrance: { width: 30, height: 110 },
  area: { width: 300, height: 180 },
}

export function addZone(
  plan: OfficePlan,
  floorId: string,
  kind: ZoneKind,
  newId: NewId = randomId,
): { plan: OfficePlan; zoneId: string } {
  const zoneId = newId()
  const zone: PlanZone = { id: zoneId, kind, label: null, x: 40, y: 40, ...zoneSizes[kind] }
  return { plan: mapFloor(plan, floorId, (floor) => ({ ...floor, zones: [...floor.zones, zone] })), zoneId }
}

export function updateZone(
  plan: OfficePlan,
  zoneId: string,
  patch: Partial<Pick<PlanZone, 'kind' | 'label' | 'width' | 'height'>>,
): OfficePlan {
  return mapFloors(plan, (floor) => ({
    ...floor,
    zones: floor.zones.map((zone) => (zone.id === zoneId ? fitBox({ ...zone, ...patch }, floor) : zone)),
  }))
}

export function removeZone(plan: OfficePlan, zoneId: string): OfficePlan {
  return mapFloors(plan, (floor) => ({ ...floor, zones: floor.zones.filter((zone) => zone.id !== zoneId) }))
}

function fitBox<T extends { x: number; y: number; width: number; height: number }>(
  item: T,
  floor: PlanFloor,
): T {
  const width = clamp(item.width, 10, floor.width)
  const height = clamp(item.height, 10, floor.height)
  return {
    ...item,
    width,
    height,
    x: clamp(item.x, 0, floor.width - width),
    y: clamp(item.y, 0, floor.height - height),
  }
}

export function moveBox(plan: OfficePlan, id: string, x: number, y: number): OfficePlan {
  return mapFloors(plan, (floor) => ({
    ...floor,
    rooms: floor.rooms.map((room) => (room.id === id ? fitBox({ ...room, x, y }, floor) : room)),
    zones: floor.zones.map((zone) => (zone.id === id ? fitBox({ ...zone, x, y }, floor) : zone)),
  }))
}

export function snapTo(value: number): number {
  return Math.round(value / snap) * snap
}

export type PersonCard = { id: string; name: string; teamName: string | null }

export function editorFloor(
  floor: PlanFloor,
  people: ReadonlyMap<string, PersonCard>,
  unknownName: string,
): MapFloor | undefined {
  const laid = layoutPlan({ floors: [floor] }).floors[0]
  if (!laid) return undefined
  const seated = new Map(
    floor.islands.flatMap((island) =>
      island.desks.flatMap((desk) => (desk.personId ? [[desk.id, desk.personId] as const] : [])),
    ),
  )
  return {
    ...laid,
    islands: laid.islands.map((island) => ({
      ...island,
      desks: island.desks.map((desk) => {
        const personId = seated.get(desk.id)
        if (!personId) return { ...desk, person: null, arriving: false }
        return {
          ...desk,
          arriving: false,
          person: people.get(personId) ?? { id: personId, name: unknownName, teamName: null },
        }
      }),
    })),
  }
}

export function emptyCells(island: PlanIsland): { row: number; column: number }[] {
  const taken = new Set(island.desks.map((desk) => `${desk.row}:${desk.column}`))
  return islandCells(island).filter(({ row, column }) => !taken.has(`${row}:${column}`))
}

export function addDeskAt(
  plan: OfficePlan,
  islandId: string,
  cell: { row: number; column: number },
  newId: NewId = randomId,
): { plan: OfficePlan; deskId: string | null } {
  const found = findIsland(plan, islandId)
  if (!found) return { plan, deskId: null }
  const free = emptyCells(found.island).some(({ row, column }) => row === cell.row && column === cell.column)
  if (!free) return { plan, deskId: null }
  const deskId = newId()
  const desk: PlanDesk = {
    id: deskId,
    row: cell.row,
    column: cell.column,
    label: String(nextDeskNumber(found.floor)),
    note: null,
    personId: null,
  }
  const next = mapIslands(plan, (island) =>
    island.id === islandId ? { ...island, desks: [...island.desks, desk] } : island,
  )
  return { plan: next, deskId }
}

export function removeDesk(plan: OfficePlan, deskId: string): OfficePlan {
  return mapIslands(plan, (island) =>
    island.desks.some((desk) => desk.id === deskId)
      ? { ...island, desks: island.desks.filter((desk) => desk.id !== deskId) }
      : island,
  )
}

export function swapDesks(plan: OfficePlan, fromId: string, toId: string): OfficePlan {
  const from = findDesk(plan, fromId)?.desk
  const to = findDesk(plan, toId)?.desk
  if (!from || !to || fromId === toId) return plan
  return mapDesks(plan, (desk) => {
    if (desk.id === fromId) return { ...desk, personId: to.personId, note: to.note }
    if (desk.id === toId) return { ...desk, personId: from.personId, note: from.note }
    return desk
  })
}

export type Direction = 'up' | 'down' | 'left' | 'right'

export function neighborDesk(island: PlanIsland, deskId: string, direction: Direction): PlanDesk | undefined {
  const desk = island.desks.find((item) => item.id === deskId)
  if (!desk) return undefined
  const at = (row: number, column: number) =>
    island.desks.find((item) => item.row === row && item.column === column)
  if (desk.row === headRow) return direction === 'down' ? at(0, 0) : undefined
  if (direction === 'up')
    return desk.row === 0 ? (island.headDesk ? at(headRow, 0) : undefined) : at(desk.row - 1, desk.column)
  if (direction === 'down') return at(desk.row + 1, desk.column)
  if (direction === 'left') return at(desk.row, desk.column - 1)
  return at(desk.row, desk.column + 1)
}

const islandMargin = 40
const scanStep = 20

function overlaps(a: Box, b: Box): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

type Box = { x: number; y: number; width: number; height: number }

function freeSpot(
  floor: PlanFloor,
  island: PlanIsland,
  width: number,
  height: number,
): { x: number; y: number } {
  const taken = [
    ...floor.islands.map((other) => ({
      x: other.x - islandMargin,
      y: other.y - islandMargin,
      width: islandWidth(other) + islandMargin * 2,
      height: islandHeight(other) + islandMargin * 2,
    })),
    ...floor.rooms,
    ...floor.zones,
  ]
  const free = (spot: { x: number; y: number }) =>
    spot.x >= 0 &&
    spot.y >= 0 &&
    spot.x + width <= floor.width &&
    spot.y + height <= floor.height &&
    !taken.some((box) => overlaps({ ...spot, width, height }, box))
  const step = islandMargin + 10
  const beside = [
    { x: island.x + width + step, y: island.y },
    { x: island.x, y: island.y + height + step },
    { x: island.x - width - step, y: island.y },
    { x: island.x, y: island.y - height - step },
  ].find(free)
  if (beside) return { x: snapTo(beside.x), y: snapTo(beside.y) }
  let best: { x: number; y: number } | null = null
  let bestDistance = Number.POSITIVE_INFINITY
  for (let y = 0; y + height <= floor.height; y += scanStep) {
    for (let x = 0; x + width <= floor.width; x += scanStep) {
      const distance = Math.hypot(x - island.x, y - island.y)
      if (distance < bestDistance && free({ x, y })) {
        best = { x, y }
        bestDistance = distance
      }
    }
  }
  const chosen = best ?? { x: island.x + snap * 2, y: island.y + snap * 2 }
  return {
    x: clamp(chosen.x, 0, floor.width - width),
    y: clamp(chosen.y, 0, floor.height - height),
  }
}

export function duplicateIsland(
  plan: OfficePlan,
  islandId: string,
  newId: NewId = randomId,
): { plan: OfficePlan; islandId: string | null } {
  const found = findIsland(plan, islandId)
  if (!found) return { plan, islandId: null }
  const { floor, island } = found
  const copyId = newId()
  let number = nextDeskNumber(floor)
  const desks = [...island.desks]
    .sort((a, b) => a.row - b.row || a.column - b.column)
    .map((desk): PlanDesk => ({ ...desk, id: newId(), label: String(number++), personId: null }))
  const width = islandWidth(island)
  const height = islandHeight(island)
  const place = freeSpot(floor, island, width, height)
  const copy: PlanIsland = { ...island, id: copyId, desks, x: place.x, y: place.y }
  const next = mapFloor(plan, floor.id, (current) => ({ ...current, islands: [...current.islands, copy] }))
  return { plan: next, islandId: copyId }
}

export function growIsland(
  plan: OfficePlan,
  islandId: string,
  axis: 'row' | 'column',
  newId: NewId = randomId,
): OfficePlan {
  const island = findIsland(plan, islandId)?.island
  if (!island) return plan
  const shape = {
    rows: axis === 'row' ? island.rows + 1 : island.rows,
    columns: axis === 'column' ? island.columns + 1 : island.columns,
    headDesk: island.headDesk,
  }
  if (shape.rows > maxIslandRows || shape.columns > maxIslandColumns) return plan
  const kept = new Set(island.desks.map((desk) => `${desk.row}:${desk.column}`))
  const grown = reshapeIsland(plan, islandId, shape, newId)
  return mapIslands(grown, (current) =>
    current.id === islandId
      ? {
          ...current,
          desks: current.desks.filter(
            (desk) =>
              kept.has(`${desk.row}:${desk.column}`) ||
              (axis === 'row' ? desk.row === island.rows : desk.column === island.columns),
          ),
        }
      : current,
  )
}
