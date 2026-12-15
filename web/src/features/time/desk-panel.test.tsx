import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { exampleOrg } from '../../../../src/org/fixtures.js'
import { buildOfficeMap } from '../../../../src/org/office.js'
import { exampleAssignments, exampleFloors } from '../../../../src/org/office-fixtures.js'
import { findSeat } from '../org/office-search.js'
import { DeskView } from './desk-panel.js'

const map = buildOfficeMap({
  floors: exampleFloors,
  assignments: exampleAssignments,
  people: exampleOrg.people,
  teams: exampleOrg.teams,
  today: '2026-12-15',
})

function render(personId: string): string {
  return renderToStaticMarkup(
    <MemoryRouter>
      <DeskView map={map} personId={personId} />
    </MemoryRouter>,
  )
}

describe('desk panel', () => {
  it('shows the floor plan of my floor with my desk selected', () => {
    const personId = exampleAssignments[0]?.personId ?? ''
    const seat = findSeat(map, personId)
    if (!seat) throw new Error('expected a seat')
    const html = render(personId)
    expect(html).toContain(`${seat.floor.name} hoje`)
    expect(html).toContain(`sua mesa é a ${seat.desk.label}`)
    expect(html).toContain('role="img"')
    expect(html.match(/plan-desk[^"]*is-selected/g)).toHaveLength(1)
  })

  it('points to the office map when I have no fixed desk', () => {
    const html = render('no-desk-person')
    expect(html).toContain('Você ainda não tem mesa fixa')
    expect(html).toContain('href="/office"')
    expect(html).not.toContain('role="img"')
  })
})
