import { describe, expect, it } from 'vitest'
import { exampleOrg, examplePeopleIds } from '../../../../src/org/fixtures.js'
import { buildOfficeMap, type MapFloor, type Room } from '../../../../src/org/office.js'
import { exampleAssignments, exampleFloors } from '../../../../src/org/office-fixtures.js'
import { officeModel, outerWalls, roomSetup, sceneLabel } from './office-scene.js'

const map = buildOfficeMap({
  floors: exampleFloors,
  assignments: exampleAssignments,
  people: exampleOrg.people,
  teams: exampleOrg.teams,
  today: '2026-12-15',
})
const fourth = map.floors[1] as MapFloor
const viewerId = examplePeopleIds.marta as string

const room = (change: Partial<Room>): Room => ({
  id: 'room',
  name: 'Favo',
  capacity: 6,
  equipment: [],
  x: 100,
  y: 200,
  width: 220,
  height: 160,
  ...change,
})

const inside = (box: Room, spot: { x: number; y: number }) =>
  spot.x > box.x && spot.x < box.x + box.width && spot.y > box.y && spot.y < box.y + box.height

describe('office model', () => {
  const model = officeModel(fourth, viewerId)

  it('raises one desk for each desk of the plan, painted by its state', () => {
    const desks = fourth.islands.flatMap((island) => island.desks)
    const tops = (paint: string) =>
      model.solids.filter(
        (solid) => solid.paint === paint && solid.shape === 'box' && solid.lined && solid.base === 34,
      ).length
    expect(model.seats.map((seat) => seat.deskId)).toEqual(desks.map((desk) => desk.id))
    expect(tops('mine')).toBe(1)
    expect(tops('taken')).toBe(desks.filter((desk) => desk.person && desk.person.id !== viewerId).length)
    expect(tops('free') + tops('reserved') + tops('taken') + tops('mine')).toBe(desks.length)
  })

  it('seats only the people of the plan, with the viewer in the strong colour', () => {
    const heads = model.solids.filter((solid) => solid.shape === 'ball')
    const people = model.labels.filter((label) => label.kind === 'person')
    expect(heads).toHaveLength(people.length)
    expect(heads.filter((head) => head.paint === 'me')).toHaveLength(1)
    expect(people.find((label) => label.mine)).toMatchObject({ text: 'Marta Quintela', detail: 'Marta' })
  })

  it('names rooms with their seats, zones and islands', () => {
    const named = (kind: string) => model.labels.filter((label) => label.kind === kind)
    expect(named('room').map((label) => [label.text, label.detail])).toContainEqual(['Jardim', '7 lugares'])
    expect(named('zone').map((label) => label.text)).toContain('Copa')
    expect(named('island').map((label) => label.text)).toContain('Engenharia')
    expect(sceneLabel(fourth)).toBe('4º andar em 3D')
  })

  it('hangs a screen only in the rooms that have one', () => {
    const screens = (equipment: string[]) =>
      officeModel({ ...fourth, zones: [], islands: [], rooms: [room({ equipment })] }).solids.filter(
        (solid) => solid.paint === 'screen',
      )
    expect(screens(['TV'])).toHaveLength(1)
    expect(screens(['Quadro branco'])).toHaveLength(0)
  })

  it('keeps every box with a size the renderer can draw', () => {
    for (const { solids } of [model, ...model.walls]) {
      for (const solid of solids) {
        expect(solid.height).toBeGreaterThan(0)
        if (solid.shape === 'box') expect(Math.min(solid.width, solid.depth)).toBeGreaterThan(0)
      }
    }
  })

  it('draws an empty floor', () => {
    const empty = officeModel({ ...fourth, zones: [], islands: [], rooms: [] })
    expect(empty.seats).toEqual([])
    expect(empty.labels).toEqual([])
    expect(empty.solids).toHaveLength(1)
  })
})

describe('room setup', () => {
  it.each([1, 2, 4, 5, 6, 7, 8, 12])('puts %i chairs around a table inside the room', (capacity) => {
    const box = room({ capacity, width: 420, height: 200 })
    const { table, chairs } = roomSetup(box)
    expect(table).not.toBeNull()
    expect(chairs).toHaveLength(capacity)
    expect(chairs.every((chair) => inside(box, chair))).toBe(true)
  })

  it('turns the table along the longer side of the room', () => {
    const { table, chairs } = roomSetup(room({ capacity: 4, width: 140, height: 260 }))
    expect(table && table.depth > table.width).toBe(true)
    expect(new Set(chairs.map((chair) => chair.side))).toEqual(new Set(['left', 'right']))
  })

  it.each([14, 30, 80])('sets %i seats in rows when no table fits them', (capacity) => {
    const box = room({ capacity })
    const { table, chairs } = roomSetup(box)
    expect(table).toBeNull()
    expect(chairs).toHaveLength(capacity)
    expect(chairs.every((chair) => inside(box, chair))).toBe(true)
  })
})

describe('outer walls', () => {
  it('has one wall for each side, with the windows of the plan', () => {
    const walls = outerWalls(fourth)
    const windows = (side: string) =>
      walls.find((wall) => wall.side === side)?.solids.filter((solid) => solid.paint === 'glass').length ?? 0
    expect(walls.map((wall) => wall.side)).toEqual(['north', 'south', 'west', 'east'])
    expect(windows('south')).toBeGreaterThan(0)
    expect(windows('west')).toBeGreaterThan(0)
    expect(windows('north') + windows('east')).toBe(0)
  })
})
