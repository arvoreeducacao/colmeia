import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import type { Feature } from '../app/feature.js'
import { fixtureSession } from '../session/fixture-session.js'
import type { Session } from '../session/session.js'
import { buildNav } from './nav.js'
import { NavProvider, useOpensInPeopleOps } from './nav-context.js'

const features: Feature[] = [
  {
    id: 'people',
    routes: [],
    nav: [
      { slot: 'people', to: '/people' },
      { slot: 'my_data', to: '/me/data' },
    ],
  },
]

function Probe({ to }: { to: string }) {
  return <p>{useOpensInPeopleOps(to) ? 'away' : 'here'}</p>
}

const probe = (session: Session, to: string) =>
  renderToStaticMarkup(
    <NavProvider nav={buildNav(features, session)}>
      <Probe to={to} />
    </NavProvider>,
  )

it('knows when a link changes the area of the menu, for each person', () => {
  const peopleTeam: Session = { ...fixtureSession, roles: ['employee', 'people_team'] }
  const employee: Session = { ...fixtureSession, roles: ['employee'] }
  expect(probe(peopleTeam, '/people/p-1')).toBe('<p>away</p>')
  expect(probe(peopleTeam, '/me/data')).toBe('<p>here</p>')
  expect(probe(employee, '/people/p-1')).toBe('<p>here</p>')
})
