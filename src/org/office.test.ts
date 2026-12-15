import { describe, expect, it } from 'vitest'
import { exampleOrg, examplePeopleIds } from './fixtures.js'
import { buildOfficeMap, type Floor, officeMapSchema } from './office.js'
import { exampleAssignments, exampleDeskId, exampleFloors } from './office-fixtures.js'

const today = '2026-12-15'

function build(assignments = exampleAssignments, floors: Floor[] = exampleFloors) {
  return buildOfficeMap({ floors, assignments, people: exampleOrg.people, teams: exampleOrg.teams, today })
}

function deskOf(map: ReturnType<typeof build>, personId: string) {
  return map.floors
    .flatMap((floor) => floor.islands.flatMap((island) => island.desks))
    .find((desk) => desk.person?.id === personId)
}

const id = (key: string) => examplePeopleIds[key] as string

describe('buildOfficeMap', () => {
  it('puts each assigned person at the desk with the name of the team', () => {
    const map = build()
    expect(officeMapSchema.parse(map)).toEqual(map)
    const desk = deskOf(map, id('marta'))
    expect(desk?.id).toBe(exampleDeskId(4, 25))
    expect(desk?.person).toEqual({ id: id('marta'), name: 'Marta Quintela', teamName: 'Gente e DP' })
  })

  it('leaves out people who left or did not start yet', () => {
    const map = build()
    expect(deskOf(map, id('fabio'))).toBeUndefined()
    expect(deskOf(map, id('elisa'))).toBeUndefined()
    expect(map.seated).toBe(28)
  })

  it('counts everyone present in the headcount, seated or not', () => {
    expect(build().headcount).toBe(28)
    expect(build([]).headcount).toBe(28)
  })

  it('keeps people on leave at their desk', () => {
    expect(deskOf(build(), id('hugo'))?.id).toBe(exampleDeskId(3, 11))
  })

  it('ignores unknown desks, a second person at a taken desk and a second desk for the same person', () => {
    const map = build([
      { deskId: exampleDeskId(4, 1), personId: id('diego') },
      { deskId: exampleDeskId(4, 1), personId: id('nina') },
      { deskId: exampleDeskId(4, 2), personId: id('diego') },
      { deskId: exampleDeskId(9, 1), personId: id('pedro') },
    ])
    expect(map.seated).toBe(1)
    expect(deskOf(map, id('diego'))?.id).toBe(exampleDeskId(4, 1))
    expect(deskOf(map, id('nina'))).toBeUndefined()
    expect(deskOf(map, id('pedro'))).toBeUndefined()
  })

  it('keeps floors, rooms and zones as they are', () => {
    const map = build([])
    expect(map.floors.map((floor) => floor.rooms.length)).toEqual([2, 4])
    expect(map.floors[1]?.zones.map((zone) => zone.kind)).toContain('reception')
    expect(map.seated).toBe(0)
  })
})
