import { describe, expect, it } from 'vitest'
import { examplePeopleIds } from './fixtures.js'
import { exampleDeskId, exampleOfficePlan } from './office-fixtures.js'
import { findPlanProblems, layoutPlan, type OfficePlan, officePlanSchema, type PlanIsland } from './plan.js'

const id = (key: string) => examplePeopleIds[key] as string
const uuid = (n: number) => `00000000-0000-4000-8000-7777${String(n).padStart(8, '0')}`

function planWith(island: PlanIsland): OfficePlan {
  return {
    revision: 0,
    floors: [
      { id: uuid(1), name: 'Térreo', width: 1000, height: 600, rooms: [], zones: [], islands: [island] },
    ],
  }
}

const desk = (n: number, row: number, column: number, personId: string | null = null) => ({
  id: uuid(100 + n),
  row,
  column,
  label: String(n),
  note: null,
  personId,
})

describe('office plan', () => {
  it('accepts the example plan as it is', () => {
    expect(officePlanSchema.parse(exampleOfficePlan)).toEqual(exampleOfficePlan)
    expect(findPlanProblems(exampleOfficePlan)).toEqual([])
  })

  it('keeps one Google calendar per room and out of the map everyone reads', () => {
    const [floor] = exampleOfficePlan.floors
    if (!floor) throw new Error('example plan needs a floor')
    const withCalendars = (...calendars: unknown[]) => ({
      revision: 0,
      floors: [
        { ...floor, rooms: floor.rooms.map((room, index) => ({ ...room, calendarId: calendars[index] })) },
      ],
    })
    const problemsOf = (plan: unknown) =>
      officePlanSchema.safeParse(plan).error?.issues.map((issue) => issue.path.join('.'))
    const calendar = 'Example-Room@resource.calendar.google.com'
    expect(officePlanSchema.parse(withCalendars(calendar)).floors[0]?.rooms).toMatchObject([
      { calendarId: calendar.toLowerCase() },
      { calendarId: null },
    ])
    expect(problemsOf(withCalendars(calendar, calendar))).toEqual(['floors.0.rooms.1.calendarId'])
    expect(problemsOf(withCalendars('someone@example.com'))).toEqual(['floors.0.rooms.0.calendarId'])
    expect(JSON.stringify(layoutPlan(exampleOfficePlan))).not.toContain('calendar')
  })

  it('lays out an island with a head desk above a grid of two columns', () => {
    const island: PlanIsland = {
      id: uuid(2),
      label: 'Atendimento',
      x: 100,
      y: 200,
      rows: 3,
      columns: 2,
      headDesk: true,
      desks: [desk(2, 0, 1), desk(1, -1, 0, id('marta')), desk(3, 2, 0)],
    }
    const { floors, assignments } = layoutPlan(planWith(island))
    expect(floors[0]?.islands[0]).toEqual({
      id: uuid(2),
      label: 'Atendimento',
      desks: [
        { id: uuid(101), label: '1', note: null, x: 100, y: 200, width: 96, chair: 'up' },
        { id: uuid(102), label: '2', note: null, x: 150, y: 236, width: 46, chair: 'right' },
        { id: uuid(103), label: '3', note: null, x: 100, y: 308, width: 46, chair: 'left' },
      ],
    })
    expect(assignments).toEqual([{ deskId: uuid(101), personId: id('marta') }])
  })

  it('finds desks outside the island, two desks in one place and a person at two desks', () => {
    const island: PlanIsland = {
      id: uuid(3),
      label: '',
      x: 0,
      y: 0,
      rows: 2,
      columns: 2,
      headDesk: false,
      desks: [
        desk(1, 0, 0, id('diego')),
        desk(2, 0, 0),
        desk(3, 2, 0),
        desk(4, -1, 0),
        desk(5, 1, 1, id('diego')),
      ],
    }
    expect(findPlanProblems(planWith(island)).map((item) => item.problem)).toEqual([
      'two_desks_in_one_place',
      'desk_outside_island',
      'desk_outside_island',
      'person_at_two_desks',
    ])
  })

  it('finds an id used twice', () => {
    const island: PlanIsland = {
      id: uuid(1),
      label: '',
      x: 0,
      y: 0,
      rows: 1,
      columns: 1,
      headDesk: false,
      desks: [desk(1, 0, 0)],
    }
    const result = officePlanSchema.safeParse(planWith(island))
    expect(result.success).toBe(false)
    expect(result.error?.issues.map((issue) => [issue.message, issue.path.join('.')])).toEqual([
      ['duplicate_id', 'floors.0.islands.0.id'],
    ])
  })

  it('puts the chairs of a bench above the first row and below the last', () => {
    const island: PlanIsland = {
      id: uuid(4),
      label: 'Vendas',
      x: 0,
      y: 0,
      rows: 2,
      columns: 3,
      headDesk: false,
      desks: [desk(1, 0, 2), desk(2, 1, 0)],
    }
    const desks = layoutPlan(planWith(island)).floors[0]?.islands[0]?.desks
    expect(desks?.map((item) => item.chair)).toEqual(['up', 'down'])
  })

  it('keeps the seats of the example plan on their desks', () => {
    const { assignments } = layoutPlan(exampleOfficePlan)
    expect(assignments).toContainEqual({ deskId: exampleDeskId(4, 25), personId: id('marta') })
  })
})
