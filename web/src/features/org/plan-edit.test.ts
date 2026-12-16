import { describe, expect, it } from 'vitest'
import { examplePeopleIds } from '../../../../src/org/fixtures.js'
import { exampleDeskId, exampleFloorId, exampleOfficePlan } from '../../../../src/org/office-fixtures.js'
import { findPlanProblems, type OfficePlan } from '../../../../src/org/plan.js'
import {
  addDeskAt,
  addFloor,
  addIsland,
  addZone,
  duplicateIsland,
  emptyCells,
  findDesk,
  findIsland,
  growIsland,
  moveBox,
  moveFloor,
  moveIsland,
  neighborDesk,
  nextDeskNumber,
  removeDesk,
  removeFloor,
  removeIsland,
  reshapeIsland,
  seatOf,
  seatPerson,
  seatsLostByReshape,
  swapDesks,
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
    const map = editorFloor(floor, people, 'Pessoa fora da Colmeia')
    const desks = map?.islands.flatMap((island) => island.desks) ?? []
    expect(desks.find((desk) => desk.id === exampleDeskId(4, 25))?.person?.name).toBe('Marta Quintela')
    expect(desks.find((desk) => desk.id === exampleDeskId(4, 26))?.person?.name).toBe('Pessoa fora da Colmeia')
    expect(desks.find((desk) => desk.id === exampleDeskId(4, 27))?.person).toBeNull()
  })
})

describe('editing desks and islands in place', () => {
  const sales = () => {
    const island = exampleOfficePlan.floors[1]?.islands[0]
    if (!island) throw new Error('example plan needs an island on the fourth floor')
    return island
  }

  it('removes a desk and adds a new one back in the empty cell', () => {
    const removed = removeDesk(exampleOfficePlan, exampleDeskId(4, 3))
    const island = findIsland(removed, sales().id)?.island
    expect(island && emptyCells(island)).toEqual([{ row: 0, column: 2 }])
    const added = addDeskAt(removed, sales().id, { row: 0, column: 2 }, counter())
    expect(added.deskId).not.toBeNull()
    const desk = added.deskId ? findDesk(added.plan, added.deskId)?.desk : undefined
    expect(desk).toMatchObject({ row: 0, column: 2, label: '49', personId: null })
    expect(findPlanProblems(added.plan)).toEqual([])
  })

  it('refuses to add a desk on a cell that already has one', () => {
    const result = addDeskAt(exampleOfficePlan, sales().id, { row: 0, column: 0 }, counter())
    expect(result).toEqual({ plan: exampleOfficePlan, deskId: null })
  })

  it('swaps who sits at two desks, notes included', () => {
    const noted = updateDesk(exampleOfficePlan, exampleDeskId(4, 5), { note: 'Liderança' })
    const from = findDesk(noted, exampleDeskId(4, 1))?.desk
    const next = swapDesks(noted, exampleDeskId(4, 1), exampleDeskId(4, 5))
    expect(findDesk(next, exampleDeskId(4, 5))?.desk).toMatchObject({ personId: from?.personId, note: null })
    expect(findDesk(next, exampleDeskId(4, 1))?.desk).toMatchObject({ personId: null, note: 'Liderança' })
  })

  it('finds the neighbor desk in each direction and stops at the edge', () => {
    const island = sales()
    expect(neighborDesk(island, exampleDeskId(4, 1), 'right')?.id).toBe(exampleDeskId(4, 2))
    expect(neighborDesk(island, exampleDeskId(4, 1), 'down')?.id).toBe(exampleDeskId(4, 6))
    expect(neighborDesk(island, exampleDeskId(4, 1), 'left')).toBeUndefined()
    expect(neighborDesk(island, exampleDeskId(4, 1), 'up')).toBeUndefined()
  })

  it('duplicates an island beside it with new desks and nobody seated', () => {
    const result = duplicateIsland(exampleOfficePlan, sales().id, counter())
    const copy = result.islandId ? findIsland(result.plan, result.islandId)?.island : undefined
    expect(copy).toMatchObject({ label: 'Novos Negócios', rows: 2, columns: 5 })
    const others = result.plan.floors[1]?.islands.filter((island) => island.id !== copy?.id) ?? []
    const box = (island: { x: number; y: number; rows: number; columns: number; headDesk: boolean }) => ({
      left: island.x,
      top: island.y,
      right: island.x + island.columns * 50,
      bottom: island.y + (island.rows + (island.headDesk ? 1 : 0)) * 36,
    })
    const mine = copy ? box(copy) : undefined
    for (const other of others.map(box)) {
      const apart =
        !mine ||
        mine.right <= other.left ||
        other.right <= mine.left ||
        mine.bottom <= other.top ||
        other.bottom <= mine.top
      expect(apart).toBe(true)
    }
    expect(copy?.desks.every((desk) => desk.personId === null)).toBe(true)
    expect(copy?.desks.map((desk) => desk.label).slice(0, 2)).toEqual(['49', '50'])
    expect(findPlanProblems(result.plan)).toEqual([])
  })

  it('grows an island by one row or column and keeps empty cells empty', () => {
    const holed = removeDesk(exampleOfficePlan, exampleDeskId(4, 3))
    const wider = growIsland(holed, sales().id, 'column', counter())
    const island = findIsland(wider, sales().id)?.island
    expect(island?.columns).toBe(6)
    expect(island && emptyCells(island)).toEqual([{ row: 0, column: 2 }])
    expect(island?.desks).toHaveLength(11)
    const taller = growIsland(wider, sales().id, 'row', counter())
    expect(findIsland(taller, sales().id)?.island.rows).toBe(3)
  })
})

describe('duplicating on a crowded floor', () => {
  it('finds the nearest free spot when no side of the island is free', () => {
    const third = exampleOfficePlan.floors[0]
    const sales = third?.islands[0]
    if (!third || !sales) throw new Error('example plan needs an island on the third floor')
    const result = duplicateIsland(exampleOfficePlan, sales.id, counter())
    const copy = result.islandId ? findIsland(result.plan, result.islandId)?.island : undefined
    const width = (copy?.columns ?? 0) * 50
    const height = ((copy?.rows ?? 0) + (copy?.headDesk ? 1 : 0)) * 36
    for (const other of third.islands) {
      const otherWidth = other.columns * 50
      const otherHeight = (other.rows + (other.headDesk ? 1 : 0)) * 36
      const apart =
        !copy ||
        copy.x + width <= other.x ||
        other.x + otherWidth <= copy.x ||
        copy.y + height <= other.y ||
        other.y + otherHeight <= copy.y
      expect(apart).toBe(true)
    }
  })
})
