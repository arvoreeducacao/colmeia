import { describe, expect, it } from 'vitest'
import { examplePeopleIds } from '../../../../src/org/fixtures.js'
import { exampleDeskId, exampleFloorId, exampleOfficePlan } from '../../../../src/org/office-fixtures.js'
import { findPlanProblems, type OfficePlan } from '../../../../src/org/plan.js'
import {
  addFloor,
  addIsland,
  addZone,
  findDesk,
  findIsland,
  moveBox,
  moveFloor,
  moveIsland,
  nextDeskNumber,
  removeFloor,
  removeIsland,
  reshapeIsland,
  seatOf,
  seatPerson,
  seatsLostByReshape,
  updateDesk,
} from './plan-edit.js'

const id = (key: string) => examplePeopleIds[key] as string

function counter(): () => string {
  let n = 0
  return () => {
    n += 1
    return `00000000-0000-4000-8000-5555${String(n).padStart(8, '0')}`
  }
}

const fourth = exampleFloorId(4)
const empty: OfficePlan = { revision: 0, floors: [] }

describe('plan editing', () => {
  it('adds a floor at the end with an empty plan', () => {
    const { plan, floorId } = addFloor(empty, 'Térreo', counter())
    expect(plan.floors).toEqual([
      { id: floorId, name: 'Térreo', width: 1200, height: 640, rooms: [], zones: [], islands: [] },
    ])
  })

  it('adds an island with a head desk and numbers its desks after the last one on the floor', () => {
    const { plan, islandId } = addIsland(
      exampleOfficePlan,
      fourth,
      { rows: 3, columns: 2, headDesk: true },
      counter(),
    )
    const island = findIsland(plan, islandId)?.island
    expect(island?.desks.map((desk) => [desk.row, desk.column, desk.label])).toEqual([
      [-1, 0, '49'],
      [0, 0, '50'],
      [0, 1, '51'],
      [1, 0, '52'],
      [1, 1, '53'],
      [2, 0, '54'],
      [2, 1, '55'],
    ])
    expect(findPlanProblems(plan)).toEqual([])
  })

  it('numbers the first desk of an empty floor as 1', () => {
    const { plan, floorId } = addFloor(empty, 'Térreo', counter())
    const floor = plan.floors.find((item) => item.id === floorId)
    expect(floor && nextDeskNumber(floor)).toBe(1)
  })

  it('keeps the desks and seats that still fit when an island changes shape', () => {
    const islandId = findDesk(exampleOfficePlan, exampleDeskId(4, 25))?.island.id ?? ''
    const shape = { rows: 2, columns: 2, headDesk: true }
    const island = findIsland(exampleOfficePlan, islandId)?.island
    expect(island && seatsLostByReshape(island, shape).map((desk) => desk.label)).toEqual([])
    const plan = reshapeIsland(exampleOfficePlan, islandId, shape, counter())
    const reshaped = findIsland(plan, islandId)?.island
    expect(reshaped?.desks.map((desk) => desk.label)).toEqual(['49', '25', '26', '28', '29'])
    expect(seatOf(plan, id('marta'))?.desk.id).toBe(exampleDeskId(4, 25))
    expect(seatOf(plan, id('caetano'))?.desk.id).toBe(exampleDeskId(4, 28))
    expect(findPlanProblems(plan)).toEqual([])
  })

  it('tells which seated desks a smaller island would drop', () => {
    const island = findDesk(exampleOfficePlan, exampleDeskId(4, 28))?.island
    expect(
      island &&
        seatsLostByReshape(island, { rows: 1, columns: 3, headDesk: false }).map((desk) => desk.label),
    ).toEqual(['28'])
  })

  it('moves a person to a new desk and frees the old one', () => {
    const plan = seatPerson(exampleOfficePlan, exampleDeskId(4, 27), id('marta'))
    expect(seatOf(plan, id('marta'))?.desk.id).toBe(exampleDeskId(4, 27))
    expect(findDesk(plan, exampleDeskId(4, 25))?.desk.personId).toBeNull()
    expect(findPlanProblems(plan)).toEqual([])
  })

  it('frees a desk and keeps a note on it', () => {
    const freed = seatPerson(exampleOfficePlan, exampleDeskId(4, 25), null)
    const plan = updateDesk(freed, exampleDeskId(4, 25), { note: 'Gente e DP' })
    expect(findDesk(plan, exampleDeskId(4, 25))?.desk).toMatchObject({ personId: null, note: 'Gente e DP' })
  })

  it('keeps islands, rooms and zones inside the floor when they move', () => {
    const islandId = findDesk(exampleOfficePlan, exampleDeskId(4, 1))?.island.id ?? ''
    const moved = moveIsland(exampleOfficePlan, islandId, 5000, -40)
    expect(findIsland(moved, islandId)?.island).toMatchObject({ x: 1040 - 246, y: 0 })
    const { plan, zoneId } = addZone(exampleOfficePlan, fourth, 'entrance', counter())
    const zone = moveBox(plan, zoneId, -10, 2000).floors[1]?.zones.find((item) => item.id === zoneId)
    expect(zone).toMatchObject({ x: 0, y: 780 - 110 })
  })

  it('removes an island with its desks and a floor with everything on it', () => {
    const islandId = findDesk(exampleOfficePlan, exampleDeskId(4, 25))?.island.id ?? ''
    expect(seatOf(removeIsland(exampleOfficePlan, islandId), id('marta'))).toBeUndefined()
    expect(removeFloor(exampleOfficePlan, fourth).floors.map((floor) => floor.name)).toEqual(['3º andar'])
  })

  it('changes the order of the floors', () => {
    expect(moveFloor(exampleOfficePlan, fourth, -1).floors.map((floor) => floor.name)).toEqual([
      '4º andar',
      '3º andar',
    ])
    expect(moveFloor(exampleOfficePlan, fourth, 1)).toBe(exampleOfficePlan)
  })
})

describe('editorFloor', () => {
  it('shows the seated people by name and keeps a person outside the base visible', async () => {
    const { editorFloor } = await import('./plan-edit.js')
    const floor = exampleOfficePlan.floors[1]
    if (!floor) throw new Error('example plan needs the fourth floor')
    const people = new Map([
      [id('marta'), { id: id('marta'), name: 'Marta Quintela', teamName: 'Gente e DP' }],
    ])
    const map = editorFloor(floor, people, 'Pessoa fora do Enxame')
    const desks = map?.islands.flatMap((island) => island.desks) ?? []
    expect(desks.find((desk) => desk.id === exampleDeskId(4, 25))?.person?.name).toBe('Marta Quintela')
    expect(desks.find((desk) => desk.id === exampleDeskId(4, 26))?.person?.name).toBe('Pessoa fora do Enxame')
    expect(desks.find((desk) => desk.id === exampleDeskId(4, 27))?.person).toBeNull()
  })
})
