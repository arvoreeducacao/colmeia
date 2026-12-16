import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { exampleOrg, examplePeopleIds } from '../../../../src/org/fixtures.js'
import { buildOfficeMap, type OfficeMap } from '../../../../src/org/office.js'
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

function render(
  personId: string,
  { present = true, data = map }: { present?: boolean; data?: OfficeMap } = {},
) {
  return renderToStaticMarkup(
    <MemoryRouter>
      <DeskView map={data} viewer={{ person: { id: personId, name: 'Pessoa', teamName: null }, present }} />
    </MemoryRouter>,
  )
}

describe('desk panel', () => {
  it('shows the plan of my floor with my desk marked and a way to leave it', () => {
    const personId = examplePeopleIds.marta as string
    const seat = findSeat(map, personId)
    if (!seat) throw new Error('expected a seat')
    const html = render(personId)
    expect(html).toContain(`${seat.floor.name} hoje`)
    expect(html).toContain(`sua mesa é a ${seat.desk.label}`)
    expect(html).toContain('role="group"')
    expect(html.match(/plan-desk[^"]*is-mine/g)).toHaveLength(1)
    expect(html).toMatch(/aria-checked="true"[^>]*>4º andar<\/button>/)
    expect(html).toContain('Sair da minha mesa')
    expect(html).toContain('href="/office"')
  })

  it('lets a person without a desk pick one on the plan', () => {
    const html = render('00000000-0000-4000-8000-999999999999')
    expect(html).toContain('Você ainda não tem mesa fixa')
    expect(html).toContain('Escolha uma mesa livre na planta e toque em Sentar aqui.')
    expect(html).toContain('aria-label="Mesa 5, livre"')
    expect(html).not.toContain('Sair da minha mesa')
  })

  it('waits for the first day of a person who has not started', () => {
    const html = render(examplePeopleIds.murilo as string, { present: false })
    expect(html).toContain('Você escolhe a sua mesa a partir do seu primeiro dia.')
  })

  it('says so when the office has no plan yet', () => {
    const html = render(examplePeopleIds.marta as string, { data: { floors: [], seated: 0, headcount: 0 } })
    expect(html).toContain('O escritório ainda não tem planta')
    expect(html).toContain('href="/office"')
  })
})
