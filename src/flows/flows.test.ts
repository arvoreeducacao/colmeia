import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Viewer } from '../core/types.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { canAct, canFollow } from './policy.js'
import { recruitingTemplate } from './recruiting.js'
import { FlowStore } from './store.js'
import { flowTemplateSchema } from './types.js'

const viewer = (personId: string, roles: Viewer['roles'] = ['employee']): Viewer => ({ personId, roles })

describe('recruiting flow template', () => {
  it('lists the funnel stages in order with who runs each one', () => {
    expect(recruitingTemplate.stages.map((stage) => [stage.key, stage.owner])).toEqual([
      ['screening', 'agent'],
      ['assessment', 'agent'],
      ['conversation', 'agent'],
      ['people_interview', 'people_team'],
      ['leader_interview', 'leader'],
      ['offer', 'people_team'],
    ])
    expect(recruitingTemplate.approvalPoints.map((point) => point.key)).toContain('open_opening')
  })

  it('rejects a template with repeated stage keys', () => {
    const stage = recruitingTemplate.stages[0]
    expect(() => flowTemplateSchema.parse({ ...recruitingTemplate, stages: [stage, stage] })).toThrow()
  })
})

describe('who acts on a flow step', () => {
  const subject = { leaderId: people.manager, isLeaderAbove: false }

  it('lets the people team act on every step and the leader only on leader steps', () => {
    expect(canAct(viewer(people.peopleTeam, ['employee', 'people_team']), 'agent', subject)).toBe(true)
    expect(canAct(viewer(people.manager), 'leader', subject)).toBe(true)
    expect(canAct(viewer(people.manager), 'people_team', subject)).toBe(false)
    expect(canAct(viewer(people.director), 'leader', { ...subject, isLeaderAbove: true })).toBe(true)
    expect(canAct(viewer(people.peer), 'leader', subject)).toBe(false)
  })

  it('lets the requester follow the flow without acting on it', () => {
    const followed = { ...subject, requestedBy: people.analyst }
    expect(canFollow(viewer(people.analyst), followed)).toBe(true)
    expect(canFollow(viewer(people.peer), followed)).toBe(false)
    expect(canFollow(viewer(people.analyst), { ...subject, requestedBy: null })).toBe(false)
  })

  it('gives nothing to a leader the subject no longer has', () => {
    const left = { leaderId: null, isLeaderAbove: false, requestedBy: null }
    expect(canFollow(viewer(people.manager), left)).toBe(false)
    expect(canAct(viewer(people.manager), 'leader', left)).toBe(false)
    expect(canFollow(viewer(people.peopleTeam, ['people_team']), left)).toBe(true)
  })
})

describe.skipIf(!testDatabaseUrl)('flow store', () => {
  let store: FlowStore
  let close: () => Promise<void>

  beforeAll(async () => {
    const db = await openTestDatabase()
    close = db.close
    store = new FlowStore(db.pool)
    await new CoreStore(db.pool).upsertPerson({
      id: people.peopleTeam,
      name: 'Gabi',
      preferredName: null,
      workEmail: 'gabi@example.com',
      positionId: null,
      teamId: null,
      leaderId: null,
      status: 'active',
      startDate: null,
      endDate: null,
    })
  })

  afterAll(async () => {
    await close()
  })

  it('keeps who decided each approval point and why', async () => {
    await store.recordApproval({
      flow: 'recruiting',
      point: 'open_opening',
      subjectRef: 'opening:a',
      decision: 'rejected',
      reason: 'Faixa acima do que o time paga',
      decidedBy: people.peopleTeam,
    })
    await store.recordApproval({
      flow: 'recruiting',
      point: 'open_opening',
      subjectRef: 'opening:a',
      decision: 'approved',
      reason: null,
      decidedBy: people.peopleTeam,
    })
    expect((await store.listApprovals('opening:a')).map((a) => a.decision)).toEqual(['rejected', 'approved'])
  })

  it('returns the newest lessons of a step for the given scopes only', async () => {
    const base = { flow: 'recruiting', step: 'screening', kind: 'rejection' as const, authorId: null }
    await store.addLesson({ ...base, scopeRef: 'opening:a', lesson: 'first' })
    await store.addLesson({ ...base, scopeRef: 'opening:b', lesson: 'second' })
    await store.addLesson({ ...base, scopeRef: 'opening:c', lesson: 'other opening' })
    await store.addLesson({ ...base, step: 'draft', scopeRef: 'opening:a', lesson: 'other step' })
    const lessons = await store.listLessons({
      flow: 'recruiting',
      step: 'screening',
      scopeRefs: ['opening:a', 'opening:b'],
    })
    expect(lessons.map((l) => l.lesson).sort()).toEqual(['first', 'second'])
    expect(await store.listLessons({ flow: 'recruiting', step: 'screening', scopeRefs: [] })).toEqual([])
  })
})
