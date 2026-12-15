import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { exampleOrg, examplePeopleIds } from '../../../../src/org/fixtures.js'
import { exampleDeskId, exampleOfficePlan } from '../../../../src/org/office-fixtures.js'
import { buildPeopleList } from '../../../../src/profile/profile.js'
import { seatOf, seatPerson } from './plan-edit.js'
import { PeoplePanel, visiblePeople } from './plan-people.js'

const people = buildPeopleList({ ...exampleOrg, today: '2026-12-15' })
const nothing = () => undefined

describe('people panel', () => {
  it('lists people without a desk first and can show only them', () => {
    const all = visiblePeople(exampleOfficePlan, people.rows, '', 'all')
    const firstSeated = all.findIndex((entry) => entry.seat)
    expect(all.slice(firstSeated).every((entry) => entry.seat)).toBe(true)
    const unseated = visiblePeople(exampleOfficePlan, people.rows, '', 'unseated')
    expect(unseated.every((entry) => !entry.seat)).toBe(true)
    expect(unseated.length).toBe(firstSeated)
  })

  it('finds people by name or team, ignoring accents', () => {
    const someone = people.rows.find((row) => row.teamName && row.group !== 'left')
    const team = someone?.teamName ?? ''
    const found = visiblePeople(
      exampleOfficePlan,
      people.rows,
      team.normalize('NFD').replace(/\p{M}/gu, ''),
      'all',
    )
    expect(found.length).toBeGreaterThan(0)
    expect(found.every((entry) => entry.person.teamName === team || entry.person.name.includes(team))).toBe(
      true,
    )
  })

  it('names the desk it will fill when a desk is selected', () => {
    const html = renderToStaticMarkup(
      <PeoplePanel
        plan={exampleOfficePlan}
        rows={people.rows}
        deskLabel="12"
        onAssign={nothing}
        onLocate={nothing}
      />,
    )
    expect(html).toContain('Escolha quem senta na mesa 12. Enter confirma.')
    expect(html).toMatch(/aria-label="Pôr [^"]+ na mesa 12"/)
    expect(html).toContain('draggable="true"')
  })

  it('moves a person off their old desk when seated somewhere else', () => {
    const personId = examplePeopleIds.marta as string
    const before = seatOf(exampleOfficePlan, personId)
    const after = seatPerson(exampleOfficePlan, exampleDeskId(4, 5), personId)
    expect(before?.desk.id).not.toBe(exampleDeskId(4, 5))
    expect(seatOf(after, personId)?.desk.id).toBe(exampleDeskId(4, 5))
  })
})
