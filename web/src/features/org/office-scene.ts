import type { ChairSide, MapDesk, MapFloor, Room, Zone } from '../../../../src/org/office.js'
import { interpolate, plural } from '../../i18n/format.js'
import { chairGap, deskHeight, planBounds, wall } from './floor-plan.js'
import { messages } from './messages.js'
import { deskStatus } from './my-desk.js'
import { shortName } from './search.js'

const text = messages.office

export const paints = {
  ground: 'var(--card)',
  slab: 'color-mix(in srgb, var(--line) 55%, var(--canvas))',
  wall: 'color-mix(in srgb, var(--faint) 20%, var(--card))',
  cap: 'var(--plan-wall)',
  frame: 'color-mix(in srgb, var(--faint) 62%, var(--card))',
  glass: 'var(--plan-glass)',
  line: 'var(--plan-line)',
  furniture: 'var(--card)',
  chair: 'var(--cera-empty)',
  metal: 'var(--plan-line-strong)',
  fixture: 'var(--card)',
  floor: 'var(--card)',
  mat: 'var(--sel)',
  free: 'var(--card)',
  taken: 'var(--sel)',
  reserved: 'var(--cera-empty)',
  mine: 'var(--mark)',
  screen: 'color-mix(in srgb, var(--ink) 66%, var(--card))',
  person: 'color-mix(in srgb, var(--mark) 42%, var(--card))',
  me: 'var(--mark)',
  mark: 'var(--mark)',
} as const
export type Paint = keyof typeof paints

type Placed = {
  paint: Paint
  x: number
  y: number
  base: number
  height: number
  turn?: number
  lined?: boolean
}
export type Solid =
  | (Placed & { shape: 'box'; width: number; depth: number; round?: number })
  | (Placed & { shape: 'rod'; radius: number; top?: number })
  | (Placed & { shape: 'ball'; radius: number })

export type WallSide = 'north' | 'east' | 'south' | 'west'
export type OuterWall = { side: WallSide; solids: Solid[] }

export type Seat = { deskId: string; label: string; x: number; y: number; width: number; depth: number }

export type SceneLabel = {
  key: string
  kind: 'room' | 'island' | 'zone' | 'person' | 'desk'
  text: string
  detail?: string
  x: number
  y: number
  height: number
  lean?: { x: number; y: number }
  deskId?: string
  roomId?: string
  personId?: string
  mine?: boolean
}

export type OfficeModel = {
  floorId: string
  bounds: { x: number; y: number; width: number; height: number }
  solids: Solid[]
  walls: OuterWall[]
  seats: Seat[]
  labels: SceneLabel[]
}

const deskTop = 37
const seatHeight = 23
export const personTop = 70
const outerWallHeight = 92
const roomWallHeight = 84
const chairSpacing = 34

const turnOf: Record<ChairSide, number> = {
  up: Math.PI,
  down: 0,
  left: -Math.PI / 2,
  right: Math.PI / 2,
}

const towards: Record<ChairSide, { x: number; y: number }> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
}

function box(
  paint: Paint,
  [x, y, width, depth]: readonly [number, number, number, number],
  [base, height]: readonly [number, number],
  extra: { round?: number; lined?: boolean; turn?: number } = {},
): Solid {
  return { shape: 'box', paint, x: x + width / 2, y: y + depth / 2, width, depth, base, height, ...extra }
}

function centred(
  paint: Paint,
  [x, y, width, depth]: readonly [number, number, number, number],
  [base, height]: readonly [number, number],
  extra: { round?: number; lined?: boolean; turn?: number } = {},
): Solid {
  return { shape: 'box', paint, x, y, width, depth, base, height, ...extra }
}

function rod(
  paint: Paint,
  [x, y, radius]: readonly [number, number, number],
  [base, height]: readonly [number, number],
  top?: number,
): Solid {
  return {
    shape: 'rod',
    paint,
    x,
    y,
    radius,
    base,
    height,
    ...(top === undefined ? {} : { top }),
  }
}

function chairSolids(x: number, y: number, side: ChairSide, paint: Paint = 'chair'): Solid[] {
  const back = towards[side]
  return [
    rod('metal', [x, y, 7], [0, 1.6]),
    rod('metal', [x, y, 1.4], [1.6, seatHeight - 4]),
    centred(paint, [x, y, 18, 17], [seatHeight - 3, 4], { round: 1.8, turn: turnOf[side] }),
    centred(paint, [x + back.x * 9, y + back.y * 9, 17, 2.6], [seatHeight + 3, 17], {
      round: 1.2,
      turn: turnOf[side],
    }),
  ]
}

function personSolids(x: number, y: number, mine: boolean): Solid[] {
  const paint: Paint = mine ? 'me' : 'person'
  return [
    rod(paint, [x, y, 8.6], [seatHeight + 1, 24], 6.4),
    { shape: 'ball', paint, x, y, base: seatHeight + 25.5, height: 14.4, radius: 7.2 },
  ]
}

function deskParts(desk: MapDesk): { x: number; y: number; chairX: number; chairY: number } {
  const x = desk.x + desk.width / 2
  const y = desk.y + deskHeight / 2
  const side = towards[desk.chair]
  return {
    x,
    y,
    chairX: x + side.x * (desk.width / 2 + chairGap),
    chairY: y + side.y * (deskHeight / 2 + chairGap),
  }
}

function deskPaint(desk: MapDesk, viewerId: string | undefined): Paint {
  const status = deskStatus(desk, viewerId)
  if (status.kind === 'arriving') return 'reserved'
  return status.kind
}

function deskSolids(desk: MapDesk, viewerId: string | undefined): Solid[] {
  const { x, y, chairX, chairY } = deskParts(desk)
  const side = towards[desk.chair]
  const sideways = side.x !== 0
  const reach = sideways ? desk.width / 2 : deskHeight / 2
  const span = sideways ? deskHeight : desk.width
  const screen = reach - 7
  const screenX = x - side.x * screen
  const screenY = y - side.y * screen
  const turn = turnOf[desk.chair]
  const legs = [-1, 1].flatMap((left) =>
    [-1, 1].map((up) =>
      centred(
        'metal',
        [x + left * (desk.width / 2 - 3), y + up * (deskHeight / 2 - 3), 2.2, 2.2],
        [0, deskTop - 3],
      ),
    ),
  )
  return [
    centred(deskPaint(desk, viewerId), [x, y, desk.width - 1, deskHeight - 1], [deskTop - 3, 3], {
      round: 1.2,
      lined: true,
    }),
    ...legs,
    centred('screen', [screenX, screenY, 9, 5], [deskTop, 1], { turn }),
    centred('screen', [screenX, screenY, 2, 1.6], [deskTop + 1, 7], { turn }),
    centred(
      'screen',
      [screenX + side.x * 1.4, screenY + side.y * 1.4, Math.min(Math.max(span * 0.52, 22), 34), 1.6],
      [deskTop + 6, 17],
      { round: 0.7, turn },
    ),
    ...chairSolids(chairX, chairY, desk.chair),
    ...(desk.person ? personSolids(chairX, chairY, desk.person.id === viewerId) : []),
  ]
}

export type RoomChair = { x: number; y: number; side: ChairSide }
export type RoomSetup = {
  table: { x: number; y: number; width: number; depth: number } | null
  chairs: RoomChair[]
}

export function roomSetup(room: Room): RoomSetup {
  const centerX = room.x + room.width / 2
  const centerY = room.y + room.height / 2 + 8
  const wide = room.width >= room.height
  const long = (wide ? room.width : room.height) - 90
  const across = (wide ? room.height : room.width) - 84
  const ends = room.capacity % 2 === 1 ? 1 : room.capacity >= 8 ? 2 : 0
  const perSide = Math.max(1, (room.capacity - ends) / 2)
  if (perSide * chairSpacing > Math.max(long, chairSpacing * 2) || across < 24)
    return { table: null, chairs: rowsOfChairs(room) }
  const tableLong = Math.max(52, perSide * chairSpacing + 8)
  const tableShort = Math.min(46, across)
  const spot = (along: number, away: number, side: ChairSide, turned: ChairSide): RoomChair =>
    wide
      ? { x: centerX + along, y: centerY + away, side }
      : { x: centerX + away, y: centerY + along, side: turned }
  const chairs: RoomChair[] = []
  for (let index = 0; index < perSide; index += 1) {
    const along = (index - (perSide - 1) / 2) * chairSpacing
    chairs.push(spot(along, -(tableShort / 2 + chairGap), 'up', 'left'))
    if (chairs.length < room.capacity) chairs.push(spot(along, tableShort / 2 + chairGap, 'down', 'right'))
  }
  if (ends > 0 && chairs.length < room.capacity)
    chairs.push(spot(tableLong / 2 + chairGap, 0, 'right', 'down'))
  if (ends > 1) chairs.push(spot(-(tableLong / 2 + chairGap), 0, 'left', 'up'))
  return {
    table: {
      x: centerX,
      y: centerY,
      width: wide ? tableLong : tableShort,
      depth: wide ? tableShort : tableLong,
    },
    chairs,
  }
}

function rowsOfChairs(room: Room): RoomChair[] {
  const width = room.width - 44
  const height = room.height - 64
  let spacing = chairSpacing
  let columns = Math.max(1, Math.floor(width / spacing))
  while (spacing > 14 && Math.ceil(room.capacity / columns) * spacing > height) {
    spacing -= 2
    columns = Math.max(1, Math.floor(width / spacing))
  }
  const rows = Math.ceil(room.capacity / columns)
  return Array.from({ length: room.capacity }, (_, index) => {
    const row = Math.floor(index / columns)
    const inRow = Math.min(columns, room.capacity - row * columns)
    return {
      x: room.x + room.width / 2 + ((index % columns) - (inRow - 1) / 2) * spacing,
      y: room.y + room.height / 2 + 14 + (row - (rows - 1) / 2) * spacing,
      side: 'down' as const,
    }
  })
}

const hasScreen = (room: Room) => room.equipment.some((item) => /\b(tv|tel[aã]o|televis)/i.test(item))

function glassBox(
  { x, y, width, height }: { x: number; y: number; width: number; height: number },
  top: number,
): Solid[] {
  const sides = [
    [x, y - 1.5, width, 3],
    [x, y + height - 1.5, width, 3],
    [x - 1.5, y, 3, height],
    [x + width - 1.5, y, 3, height],
  ] as const
  return sides.flatMap((side) => [
    box('frame', side, [0, 3]),
    box('glass', side, [3, top - 5]),
    box('frame', side, [top - 2, 2]),
  ])
}

function roomSolids(room: Room): Solid[] {
  const { table, chairs } = roomSetup(room)
  const small = chairs.length > 0 && !table
  return [
    box('ground', [room.x, room.y, room.width, room.height], [0, 0.8]),
    ...glassBox(room, roomWallHeight),
    ...(table
      ? [
          centred('furniture', [table.x, table.y, table.width, table.depth], [deskTop - 3, 3.4], {
            round: 1.5,
            lined: true,
          }),
          centred('metal', [table.x, table.y, table.width * 0.5, table.depth * 0.3], [0, deskTop - 3]),
        ]
      : []),
    ...chairs.flatMap((chair) =>
      small
        ? [centred('chair', [chair.x, chair.y, 11, 11], [0, seatHeight], { round: 1.5 })]
        : chairSolids(chair.x, chair.y, chair.side),
    ),
    ...(hasScreen(room)
      ? [
          centred(
            'screen',
            [room.x + room.width / 2, room.y + 6, Math.min(74, room.width * 0.45), 2.4],
            [34, 38],
            { round: 1 },
          ),
        ]
      : []),
  ]
}

function kitchenSolids({ x, y, width, height }: Zone): Solid[] {
  const tableX = x + width / 2
  const tableY = y + height / 2 + 30
  const stools = [0, 60, 120, 180, 240, 300].map((degrees) => (degrees * Math.PI) / 180)
  return [
    box('floor', [x, y, width, height], [0, 1]),
    box('furniture', [x + 20, y + 20, width - 40, 26], [0, 43], { round: 1.5, lined: true }),
    rod('furniture', [tableX, tableY, 38], [deskTop - 3, 3]),
    rod('metal', [tableX, tableY, 4], [0, deskTop - 3]),
    rod('metal', [tableX, tableY, 18], [0, 1.6]),
    ...stools.flatMap((angle) => {
      const stoolX = tableX + 54 * Math.cos(angle)
      const stoolY = tableY + 54 * Math.sin(angle)
      return [
        rod('chair', [stoolX, stoolY, 8.5], [seatHeight - 3, 4]),
        rod('metal', [stoolX, stoolY, 1.6], [0, seatHeight - 3]),
        rod('metal', [stoolX, stoolY, 6], [0, 1.4]),
      ]
    }),
  ]
}

function elevatorSolids({ x, y, width, height }: Zone): Solid[] {
  const size = Math.min(height - 16, (width - 12) / 2)
  return [x, x + size + 12].flatMap((left) => [
    box('fixture', [left, y, size, size], [0, outerWallHeight], { lined: true }),
    box('metal', [left + size * 0.18, y + size, size * 0.31, 1.4], [0, 62]),
    box('metal', [left + size * 0.51, y + size, size * 0.31, 1.4], [0, 62]),
  ])
}

function stairSolids({ x, y, width, height }: Zone): Solid[] {
  const steps = Math.max(1, Math.floor(height / 11))
  const depth = height / steps
  return Array.from({ length: steps }, (_, index) =>
    box('fixture', [x, y + height - depth * (index + 1), width, depth], [0, (index + 1) * 8], {
      lined: true,
    }),
  )
}

function boothSolids({ x, y, width, height }: Zone): Solid[] {
  const boothWidth = (width - 14) / 2
  return [x, x + boothWidth + 14].flatMap((left) => [
    ...glassBox({ x: left, y, width: boothWidth, height }, 76),
    ...chairSolids(left + boothWidth / 2, y + height / 2 + 6, 'down'),
    box('furniture', [left + 6, y + 5, boothWidth - 12, 12], [deskTop - 3, 3], { round: 1 }),
  ])
}

function zoneSolids(zone: Zone): Solid[] {
  const { x, y, width, height } = zone
  if (zone.kind === 'entrance') return [box('mat', [x, y, width, height], [0, 1.6])]
  if (zone.kind === 'area') return [box('floor', [x, y, width, height], [0, 1], { lined: true })]
  if (zone.kind === 'elevators') return elevatorSolids(zone)
  if (zone.kind === 'restrooms')
    return [box('fixture', [x, y, width, height], [0, outerWallHeight], { lined: true })]
  if (zone.kind === 'stairs') return stairSolids(zone)
  if (zone.kind === 'reception')
    return [
      box('furniture', [x, y + 6, width, 18], [0, 44], { round: 3, lined: true }),
      box('metal', [x - 2, y + 4, width + 4, 22], [44, 2], { round: 0.9 }),
    ]
  if (zone.kind === 'booths') return boothSolids(zone)
  return kitchenSolids(zone)
}

const zoneLabelHeight: Record<Zone['kind'], number> = {
  kitchen: 50,
  reception: 56,
  elevators: outerWallHeight + 4,
  restrooms: outerWallHeight + 4,
  stairs: 70,
  booths: 82,
  entrance: 6,
  area: 6,
}

function sideWall(
  side: WallSide,
  length: number,
  windows: readonly { from: number; to: number }[],
  place: (from: number, to: number) => readonly [number, number, number, number],
): OuterWall {
  const solids: Solid[] = []
  let from = 0
  for (const opening of windows) {
    if (opening.from > from) solids.push(box('wall', place(from, opening.from), [0, outerWallHeight - 2]))
    solids.push(
      box('wall', place(opening.from, opening.to), [0, 26]),
      box('glass', place(opening.from, opening.to), [26, outerWallHeight - 28]),
    )
    from = opening.to
  }
  if (from < length) solids.push(box('wall', place(from, length), [0, outerWallHeight - 2]))
  solids.push(box('cap', place(0, length), [outerWallHeight - 2, 2]))
  return { side, solids }
}

export function outerWalls(floor: MapFloor): OuterWall[] {
  const width = floor.width - wall * 2
  const height = floor.height - wall * 2
  const thick = 6
  const across = Array.from(
    { length: Math.max(0, Math.floor((floor.width - wall - 80) / 120)) },
    (_, index) => ({
      from: 40 + index * 120,
      to: 120 + index * 120,
    }),
  ).filter((opening) => opening.to <= width)
  const down = Array.from(
    { length: Math.max(0, Math.floor((floor.height - wall - 260) / 110)) },
    (_, index) => ({ from: 220 + index * 110, to: 290 + index * 110 }),
  ).filter((opening) => opening.to <= height)
  const bottom = floor.height - wall
  const right = floor.width - wall
  return [
    sideWall('north', width, [], (from, to) => [wall + from, wall - thick, to - from, thick]),
    sideWall('south', width, across, (from, to) => [wall + from, bottom, to - from, thick]),
    sideWall('west', height, down, (from, to) => [wall - thick, wall + from, thick, to - from]),
    sideWall('east', height, [], (from, to) => [right, wall + from, thick, to - from]),
  ]
}

function islandLabel(island: MapFloor['islands'][number]): SceneLabel[] {
  if (!island.label || island.desks.length === 0) return []
  const spots = island.desks.map(seatOf)
  const left = Math.min(...spots.map((seat) => seat.x - seat.width / 2))
  const right = Math.max(...spots.map((seat) => seat.x + seat.width / 2))
  const top = Math.min(...spots.map((seat) => seat.y - seat.depth / 2))
  const bottom = Math.max(...spots.map((seat) => seat.y + seat.depth / 2))
  return [
    {
      key: island.id,
      kind: 'island',
      text: island.label,
      x: (left + right) / 2,
      y: (top + bottom) / 2,
      height: 0,
      lean: { x: (right - left) / 2 - 18, y: (bottom - top) / 2 - 18 },
    },
  ]
}

function personLabel(desk: MapDesk, viewerId: string | undefined): SceneLabel[] {
  if (!desk.person) return []
  const { chairX, chairY } = deskParts(desk)
  return [
    {
      key: desk.id,
      kind: 'person',
      text: desk.person.name,
      detail: shortName({ name: desk.person.name, preferredName: null }),
      x: chairX,
      y: chairY,
      height: personTop,
      deskId: desk.id,
      personId: desk.person.id,
      mine: desk.person.id === viewerId,
    },
  ]
}

function seatOf(desk: MapDesk): Seat {
  const { x, y, chairX, chairY } = deskParts(desk)
  const reach = 11
  const left = Math.min(desk.x, chairX - reach)
  const right = Math.max(desk.x + desk.width, chairX + reach)
  const top = Math.min(desk.y, chairY - reach)
  const bottom = Math.max(desk.y + deskHeight, chairY + reach)
  return {
    deskId: desk.id,
    label: desk.label,
    x: (left + right) / 2 || x,
    y: (top + bottom) / 2 || y,
    width: right - left,
    depth: bottom - top,
  }
}

export function officeModel(floor: MapFloor, viewerId?: string): OfficeModel {
  const bounds = planBounds(floor)
  const desks = floor.islands.flatMap((island) => island.desks)
  return {
    floorId: floor.id,
    bounds,
    solids: [
      box(
        'slab',
        [
          Math.min(bounds.x, wall - 6),
          Math.min(bounds.y, wall - 6),
          Math.max(bounds.width - (bounds.x < 0 ? 0 : wall * 2 - 12), 1),
          Math.max(bounds.height - (bounds.y < 0 ? 0 : wall * 2 - 12), 1),
        ],
        [-12, 12],
      ),
      ...floor.zones.flatMap(zoneSolids),
      ...floor.rooms.flatMap(roomSolids),
      ...desks.flatMap((desk) => deskSolids(desk, viewerId)),
    ],
    walls: outerWalls(floor),
    seats: desks.map(seatOf),
    labels: [
      ...floor.rooms.map(
        (room): SceneLabel => ({
          key: room.id,
          kind: 'room',
          text: room.name,
          detail: plural(room.capacity, text.seats),
          x: room.x + room.width / 2,
          y: room.y + room.height / 2,
          height: roomWallHeight + 6,
          roomId: room.id,
        }),
      ),
      ...floor.zones.map(
        (zone): SceneLabel => ({
          key: zone.id,
          kind: 'zone',
          text: zone.label || text.zones[zone.kind],
          x: zone.x + zone.width / 2,
          y: zone.kind === 'area' ? zone.y + 16 : zone.y + zone.height / 2,
          height: zoneLabelHeight[zone.kind],
        }),
      ),
      ...floor.islands.flatMap(islandLabel),
      ...desks.flatMap((desk) => personLabel(desk, viewerId)),
    ],
  }
}

export function sceneLabel(floor: MapFloor): string {
  return interpolate(text.scene.title, { floor: floor.name })
}
