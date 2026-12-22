import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadSurveys } from '../features/climate/climate-api.js'
import { loadCandidates, loadPlans } from '../features/development/api.js'
import { loadCycle, loadCycles } from '../features/reviews/performance-api.js'
import { fixtureSession } from '../session/fixture-session.js'
import type { Session } from '../session/session.js'
import { SessionProvider, useSession } from '../session/session-context.js'
import { fillPath, TeamRedirect, TeamScope, useViewScope, withScope } from './team-scope.js'

afterEach(() => vi.unstubAllGlobals())

const peopleTeam: Session = { ...fixtureSession, roles: ['employee', 'people_team', 'admin'] }
const leader: Session = { ...fixtureSession, roles: ['employee'], leads: true }

function Probe() {
  const session = useSession()
  return (
    <p>
      {useViewScope()}:{session.roles.join(',')}
    </p>
  )
}

const render = (node: React.ReactNode, session: Session, path = '/') =>
  renderToStaticMarkup(
    <SessionProvider session={session}>
      <MemoryRouter initialEntries={[path]}>{node}</MemoryRouter>
    </SessionProvider>,
  )

describe('team scope', () => {
  it('asks the server for the team only inside the team scope', () => {
    expect(withScope('/api/pulse/surveys', 'all')).toBe('/api/pulse/surveys')
    expect(withScope('/api/pulse/surveys', 'team')).toBe('/api/pulse/surveys?scope=team')
    expect(withScope('/api/x?period=15d', 'team')).toBe('/api/x?period=15d&scope=team')
  })

  it('shows the page as a leader sees it, even to someone in the people team', () => {
    expect(render(<Probe />, peopleTeam)).toContain('all:employee,people_team,admin')
    expect(
      render(
        <TeamScope>
          <Probe />
        </TeamScope>,
        peopleTeam,
      ),
    ).toContain('team:employee')
  })

  it('keeps the people team on the company page and sends a leader to the team page', () => {
    const page = (session: Session) =>
      render(
        <Routes>
          <Route
            path="/reviews/cycles/:cycleId"
            element={
              <TeamRedirect
                stay={(viewer) => viewer.roles.includes('people_team')}
                to="/me/team/reviews/:cycleId"
              >
                <p>company page</p>
              </TeamRedirect>
            }
          />
        </Routes>,
        session,
        '/reviews/cycles/c-1',
      )
    expect(page(peopleTeam)).toContain('company page')
    expect(page(leader)).not.toContain('company page')
    expect(fillPath('/me/team/reviews/:cycleId', { cycleId: 'c 1' })).toBe('/me/team/reviews/c%201')
  })

  it('adds the team scope to the reviews, plans and climate requests', async () => {
    const fetchMock = vi.fn(async () => new Response('[]', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const signal = new AbortController().signal
    await loadCycles(signal, 'team')
    await loadPlans(signal, 'team')
    await loadCandidates(signal, 'team')
    await loadSurveys(leader, 'team')(signal)
    await loadCycles(signal)
    await loadCycle('c-1', leader, 'team')(signal).catch(() => undefined)
    expect(fetchMock.mock.calls.map((call) => (call as unknown[])[0])).toEqual([
      '/api/reviews/performance/cycles?scope=team',
      '/api/development/plans?scope=team',
      '/api/development/candidates?scope=team',
      '/api/pulse/surveys?scope=team',
      '/api/reviews/performance/cycles',
      '/api/reviews/performance/cycles/c-1?scope=team',
    ])
  })
})
