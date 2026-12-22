import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { OpeningPerson } from './api/schemas.js'
import { ClosedPeople } from './closed-people.js'

const opening = { id: 'o1', stages: [{ id: 'coding', name: 'Entrevista de código' }] } as never
const person = (id: string, name: string, status: OpeningPerson['status']): OpeningPerson => ({
  id,
  candidate: { name },
  stage: 'coding',
  status,
  score: null,
  createdAt: '2026-10-20T14:00:00.000Z',
})
const render = (people: OpeningPerson[]) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ClosedPeople opening={opening} people={people} now={new Date('2026-12-22T12:00:00Z')} />
    </MemoryRouter>,
  )

describe('people of a closed opening', () => {
  it('links to each application that was not rejected', () => {
    const html = render([person('a1', 'Ana Exemplo', 'withdrawn'), person('a2', 'Bia Teste', 'rejected')])
    expect(html).toContain('href="/openings/o1/applications/a1"')
    expect(html).toContain('Entrevista de código')
    expect(html).toContain('Processo encerrado')
    expect(html).not.toContain('Bia Teste')
  })

  it('shows nothing when everyone was rejected', () => {
    expect(render([person('a2', 'Bia Teste', 'rejected')])).toBe('')
  })
})
