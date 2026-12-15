import { describe, expect, it } from 'vitest'
import { exampleOrg, examplePeopleIds } from './fixtures.js'
import { decideLeave, decideSeat, occupantsFrom, seatInPlan } from './my-desk.js'
import { buildOfficeMap, isFreeDesk, isReservedDesk } from './office.js'
import { exampleDeskId, exampleOfficePlan } from './office-fixtures.js'
import { layoutPlan } from './plan.js'

const id = (key: string) => examplePeopleIds[key] as string
const occupantOf = occupantsFrom(exampleOrg.people, '2026-12-15')
const me = id('diego')

describe('my desk rules', () => {
  it('tells who holds a desk apart: present, arriving or gone', () => {
    expect(occupantOf(id('marta'))).toBe('present')
    expect(occupantOf(id('hugo'))).toBe('present')
    expect(occupantOf(id('elisa'))).toBe('arriving')
    expect(occupantOf(id('murilo'))).toBe('arriving')
    expect(occupantOf(id('fabio'))).toBe('gone')
  })

  it('moves a person to a free desk and keeps their own desk unchanged', () => {
    expect(decideSeat(me, { note: null, personId: null }, occupantOf)).toBe('move')
    expect(decideSeat(me, { note: '   ', personId: null }, occupantOf)).toBe('move')
    expect(decideSeat(me, { note: 'Liderança', personId: me }, occupantOf)).toBe('unchanged')
  })

  it('refuses a missing, taken or reserved desk', () => {
    expect(decideSeat(me, undefined, occupantOf)).toBe('unknown_desk')
    expect(decideSeat(me, { note: null, personId: id('marta') }, occupantOf)).toBe('desk_taken')
    expect(decideSeat(me, { note: 'Liderança', personId: null }, occupantOf)).toBe('desk_reserved')
    expect(decideSeat(me, { note: null, personId: id('elisa') }, occupantOf)).toBe('desk_reserved')
  })

  it('frees the desk of someone who left the company unless the desk is reserved', () => {
    expect(decideSeat(me, { note: null, personId: id('fabio') }, occupantOf)).toBe('move')
    expect(decideSeat(me, { note: 'Visitantes', personId: id('fabio') }, occupantOf)).toBe('desk_reserved')
  })

  it('leaves only when the person has a desk', () => {
    expect(decideLeave(true)).toBe('move')
    expect(decideLeave(false)).toBe('unchanged')
  })

  it('seats a person at one desk and frees the one they had', () => {
    const plan = seatInPlan(exampleOfficePlan, me, exampleDeskId(4, 7))
    const desks = plan.floors.flatMap((floor) => floor.islands.flatMap((island) => island.desks))
    expect(desks.filter((desk) => desk.personId === me).map((desk) => desk.id)).toEqual([exampleDeskId(4, 7)])
    expect(desks.find((desk) => desk.id === exampleDeskId(4, 1))?.personId).toBeNull()
    const left = seatInPlan(plan, me, null)
    expect(
      left.floors
        .flatMap((floor) => floor.islands.flatMap((island) => island.desks))
        .some((desk) => desk.personId === me),
    ).toBe(false)
  })

  it('marks reserved, kept and free desks on the map', () => {
    const map = buildOfficeMap({ ...layoutPlan(exampleOfficePlan), ...exampleOrg, today: '2026-12-15' })
    const desks = new Map(
      map.floors
        .flatMap((floor) => floor.islands.flatMap((island) => island.desks))
        .map((desk) => [desk.id, desk]),
    )
    const desk = (floor: number, number: number) => desks.get(exampleDeskId(floor, number))
    expect(desk(4, 18)).toMatchObject({ person: null, arriving: true })
    expect(desk(4, 34)).toMatchObject({ person: null, arriving: false })
    expect(isReservedDesk({ note: 'Visitantes' })).toBe(true)
    expect(isReservedDesk({ note: '' })).toBe(false)
    expect([desk(4, 7), desk(4, 34)].every((item) => item && isFreeDesk(item))).toBe(true)
    expect([desk(4, 1), desk(4, 18), desk(4, 30)].some((item) => item && isFreeDesk(item))).toBe(false)
  })
})
