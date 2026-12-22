import { matchRoutes } from 'react-router'
import { describe, expect, it } from 'vitest'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type { Session } from '../../session/session.js'
import { activeNavItem, buildNav } from '../../shell/nav.js'
import { feature as reviews } from '../reviews/feature.js'
import { feature } from './feature.js'

const features = [reviews, feature]
const employee: Session = { ...fixtureSession, roles: ['employee'], leads: false }
const leader: Session = { ...employee, leads: true }
const peopleTeam: Session = { ...employee, roles: ['employee', 'people_team'] }
const peopleTeamLeader: Session = { ...peopleTeam, leads: true }

const lit = (path: string, session: Session) => activeNavItem(buildNav(features, session), path)?.slot
const title = 'Histórico de avaliações'

describe('the areas of the past reviews', () => {
  it('keeps the menu on the area the page belongs to', () => {
    for (const session of [peopleTeam, peopleTeamLeader]) {
      expect(lit('/reviews/history', session)).toBe('performance')
      expect(lit('/reviews/history/surveys/1', session)).toBe('performance')
      expect(lit('/me/reviews/history/reviews/1', session)).toBe('my_reviews')
    }
    for (const session of [leader, peopleTeamLeader])
      expect(lit('/me/team/reviews/history/reviews/1', session)).toBe('team_reviews')
    expect(lit('/me/reviews/history', employee)).toBe('my_reviews')
  })

  it('opens the company history only for the people team', () => {
    const opens = (session: Session, path: string) => renderSignedIn(path, session, features).includes(title)
    expect(opens(peopleTeam, '/reviews/history')).toBe(true)
    expect(opens(peopleTeamLeader, '/reviews/history')).toBe(true)
    expect(opens(employee, '/reviews/history')).toBe(false)
    expect(opens(leader, '/reviews/history')).toBe(false)
    expect(opens(employee, '/me/reviews/history')).toBe(true)
    expect(opens(leader, '/me/team/reviews/history')).toBe(true)
  })

  it('never takes the team history for a cycle', () => {
    const routes = features.flatMap((item) => item.routes)
    expect(matchRoutes(routes, '/me/team/reviews/history')?.at(-1)?.route.path).toBe(
      'me/team/reviews/history',
    )
  })
})
