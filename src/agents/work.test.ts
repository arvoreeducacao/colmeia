import { Hono } from 'hono'
import { describe, expect, it } from 'vitest'
import type { AuthEnv } from '../auth/middleware.js'
import type { Viewer } from '../core/types.js'
import type { DoneAction } from './actions.js'
import {
  agentsOf,
  createAgentWorkApi,
  startOfYesterday,
  summarizeWork,
  visibleAreas,
  workSchema,
} from './work.js'

const actions: DoneAction[] = [
  {
    agent: 'recruiting',
    action: 'screening',
    subjectRef: 'application:a1',
    occurredAt: '2026-12-16T15:00:00.000Z',
  },
  {
    agent: 'recruiting',
    action: 'screening',
    subjectRef: 'application:a2',
    occurredAt: '2026-12-16T18:00:00.000Z',
  },
  {
    agent: 'pulse',
    action: 'read_themes',
    subjectRef: 'pulse_survey:s1',
    occurredAt: '2026-12-16T12:00:00.000Z',
  },
  {
    agent: 'listening',
    action: 'triage',
    subjectRef: 'listening:r1',
    occurredAt: '2026-12-16T19:00:00.000Z',
  },
]

function apiAs(viewer: Viewer, seen: { agents?: readonly string[]; since?: string } = {}) {
  const app = new Hono<AuthEnv>()
  app.use('*', async (c, next) => {
    c.set('viewer', viewer)
    await next()
  })
  app.route(
    '/',
    createAgentWorkApi({
      source: {
        done: async (agents, since) => {
          seen.agents = agents
          seen.since = since
          return actions.filter((action) => agents.includes(action.agent))
        },
      },
      now: () => new Date('2026-12-16T20:00:00.000Z'),
    }),
  )
  return app
}

describe('agent work', () => {
  it('groups the same action, keeps the newest time and names the subject only when it is one', () => {
    const items = summarizeWork(actions)
    expect(items.map((item) => [item.agent, item.action, item.count, item.subjectRef])).toEqual([
      ['recruiting', 'screening', 2, null],
      ['pulse', 'read_themes', 1, 'pulse_survey:s1'],
    ])
    expect(items[0]?.lastAt).toBe('2026-12-16T18:00:00.000Z')
  })

  it('starts at midnight of yesterday in São Paulo', () => {
    expect(startOfYesterday(new Date('2026-12-16T20:00:00.000Z'))).toBe('2026-12-15T03:00:00.000Z')
    expect(startOfYesterday(new Date('2026-12-16T02:00:00.000Z'))).toBe('2026-12-14T03:00:00.000Z')
  })

  it('shows each area only to the roles of its screens', () => {
    expect(visibleAreas({ personId: 'p', roles: ['payroll'] })).toEqual(['openings'])
    expect(visibleAreas({ personId: 'p', roles: ['employee', 'listening_recipient'] })).toEqual([])
    expect(agentsOf(['climate'])).toEqual(['pulse'])
  })

  it('answers the people team without listening and refuses who sees no area', async () => {
    const seen: { agents?: readonly string[]; since?: string } = {}
    const response = await apiAs({ personId: 'p', roles: ['people_team'] }, seen).request('/')
    expect(response.status).toBe(200)
    const body = workSchema.parse(await response.json())
    expect(body.since).toBe('2026-12-15T03:00:00.000Z')
    expect(seen.agents).not.toContain('listening')
    expect(body.items.map((item) => item.area)).toEqual(['openings', 'climate'])
    const payroll = workSchema.parse(
      await (await apiAs({ personId: 'p', roles: ['payroll'] }).request('/')).json(),
    )
    expect(payroll.items.map((item) => item.area)).toEqual(['openings'])
    expect((await apiAs({ personId: 'p', roles: ['employee'] }).request('/')).status).toBe(403)
  })
})
