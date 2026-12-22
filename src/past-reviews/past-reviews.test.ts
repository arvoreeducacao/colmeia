import { Hono } from 'hono'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AuthEnv } from '../auth/middleware.js'
import { lines, people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Role, Viewer } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createTestVault } from '../security/testing.js'
import { pastFeedbackAccess, pastReviewAccess } from './access.js'
import { createPastReviewsModule } from './index.js'
import { groupedQuestion, type PastImport, visibleReview } from './model.js'

const viewer = (personId: string, ...roles: Role[]): Viewer => ({ personId, roles: ['employee', ...roles] })

const viewers = {
  ceo: viewer(people.ceo),
  director: viewer(people.director),
  manager: viewer(people.manager),
  analyst: viewer(people.analyst),
  peer: viewer(people.peer),
  peopleTeam: viewer(people.peopleTeam, 'people_team'),
  payroll: viewer(people.payroll, 'payroll'),
  recipient: viewer(people.recipient, 'listening_recipient'),
  admin: viewer(people.admin, 'admin'),
}
type Name = keyof typeof viewers
const names = Object.keys(viewers) as Name[]

describe('who reads a past review', () => {
  const readers = (review: Parameters<typeof pastReviewAccess>[1]) =>
    names.filter((name) => pastReviewAccess(viewers[name], review, lines).read)
  const of = (personId: string | null, extra = {}) => ({ personId, left: false, released: true, ...extra })

  it('is the person, the leaders above and the people team', () => {
    expect(readers(of(people.analyst))).toEqual(['ceo', 'director', 'manager', 'analyst', 'peopleTeam'])
  })

  it('waits for the release before the person reads it', () => {
    expect(readers(of(people.analyst, { released: false }))).not.toContain('analyst')
  })

  it('is only the people team once the person left or is unknown', () => {
    expect(readers(of(people.analyst, { left: true }))).toEqual(['peopleTeam'])
    expect(readers(of(null, { left: true }))).toEqual(['peopleTeam'])
  })

  it('shows who wrote only to the people team, never about their own review', () => {
    const authors = (personId: string) =>
      names.filter((name) => pastReviewAccess(viewers[name], of(personId), lines).authors)
    expect(authors(people.analyst)).toEqual(['peopleTeam'])
    expect(authors(people.peopleTeam)).toEqual([])
  })
})

describe('who reads a past feedback', () => {
  const feedback = {
    giverId: people.peer,
    receiverId: people.analyst,
    receiverLeft: false,
    anonymous: false,
    hiddenFromReceiver: false,
  }
  const readers = (change: Partial<typeof feedback>) =>
    names.filter((name) => pastFeedbackAccess(viewers[name], { ...feedback, ...change }).read)

  it('is who gave, who received and the people team, never the leaders', () => {
    expect(names.filter((name) => pastFeedbackAccess(viewers[name], feedback).read)).toEqual([
      'analyst',
      'peer',
      'peopleTeam',
    ])
  })

  it('is only the people team once who received it left', () => {
    expect(readers({ receiverLeft: true })).toEqual(['peopleTeam'])
  })

  it('stays hidden from who received it when it was hidden there, even in the people team', () => {
    expect(readers({ hiddenFromReceiver: true })).toEqual(['peer', 'peopleTeam'])
    expect(readers({ hiddenFromReceiver: true, receiverId: people.peopleTeam })).toEqual(['peer'])
  })

  it('keeps an anonymous giver from who received it', () => {
    const anonymous = { ...feedback, anonymous: true }
    expect(pastFeedbackAccess(viewers.analyst, anonymous)).toEqual({ read: true, giver: false })
    expect(pastFeedbackAccess(viewers.peopleTeam, anonymous).giver).toBe(true)
  })
})

describe('grouping', () => {
  const question = {
    text: 'Clima',
    kind: 'scale' as const,
    category: null,
    answered: 5,
    score: 4,
    options: [{ label: '4', count: 5 }],
  }

  it('drops the result of a question fewer than five people answered and of every open question', () => {
    expect(groupedQuestion(question)).toEqual(question)
    expect(groupedQuestion({ ...question, answered: 4 })).toMatchObject({
      answered: 0,
      score: null,
      options: [],
    })
    expect(groupedQuestion({ ...question, kind: 'open' })).toMatchObject({
      answered: 5,
      score: null,
      options: [],
    })
  })

  it('drops the author and the order of the comments', () => {
    const review = {
      average: 3,
      zone: null,
      scaleMax: 5,
      criteria: [
        {
          name: 'Entrega',
          detail: null,
          average: 3,
          self: null,
          leader: null,
          comments: [
            { text: 'Zela pelo prazo', author: 'Bia' },
            { text: 'Ajuda o time', author: 'Caio' },
          ],
        },
      ],
    }
    expect(visibleReview(review, false).criteria[0]?.comments).toEqual([
      { text: 'Ajuda o time' },
      { text: 'Zela pelo prazo' },
    ])
    expect(visibleReview(review, true)).toBe(review)
  })
})

describe.skipIf(!testDatabaseUrl)('past reviews on PostgreSQL', () => {
  let pool: Pool
  let close: () => Promise<void>
  let current: Viewer = viewers.peopleTeam
  let app: Hono<AuthEnv>
  const formerId = '00000000-0000-4000-8000-000000000010'

  const source = (id: number, name: string, email: string | null = `${name}@example.com`) => ({
    id,
    name,
    email,
  })
  const review = (id: number, person: ReturnType<typeof source>, released = true) => ({
    id,
    cycleId: 1,
    person,
    released,
    result: {
      average: 3.5,
      zone: 'Atende',
      scaleMax: 5,
      criteria: [
        {
          name: 'Entrega',
          detail: null,
          average: 3.5,
          self: 4,
          leader: 3,
          comments: [{ text: `comment-${id}`, author: source(99, 'secret-author') }],
        },
      ],
    },
  })
  const scale = (answered: number) => ({
    text: `scale-${answered}`,
    kind: 'scale' as const,
    category: null,
    answered,
    score: 4,
    options: [{ label: '4', count: answered }],
  })

  const payload: PastImport = {
    source: 'teamguide',
    cycles: [{ id: 1, name: 'Ciclo 2023', startsOn: '2023-01-01', endsOn: '2023-06-30' }],
    reviews: [
      review(1, source(11, 'analyst', 'ANALYST@example.com')),
      review(2, source(12, 'former')),
      review(3, source(13, 'stranger', null)),
      review(4, source(14, 'peopleTeam')),
      review(5, source(15, 'peer'), false),
      {
        ...review(6, source(16, 'ceo')),
        result: { average: null, zone: null, scaleMax: null, criteria: [] },
      },
      { ...review(7, source(17, 'ceo')), cycleId: 9 },
    ],
    feedbacks: [
      {
        id: 1,
        giver: source(15, 'peer'),
        receiver: source(11, 'analyst'),
        kind: 'positive',
        anonymous: false,
        hiddenFromReceiver: false,
        givenOn: '2026-05-04',
        text: 'feedback-1',
      },
      {
        id: 2,
        giver: source(15, 'peer'),
        receiver: source(11, 'analyst'),
        kind: 'constructive',
        anonymous: false,
        hiddenFromReceiver: false,
        givenOn: '2026-05-05',
        text: null,
      },
      {
        id: 3,
        giver: source(15, 'peer'),
        receiver: source(11, 'analyst'),
        kind: 'constructive',
        anonymous: false,
        hiddenFromReceiver: true,
        givenOn: '2026-05-06',
        text: 'feedback-3',
      },
      {
        id: 4,
        giver: source(15, 'peer'),
        receiver: source(12, 'former'),
        kind: 'positive',
        anonymous: false,
        hiddenFromReceiver: false,
        givenOn: '2026-05-07',
        text: 'feedback-4',
      },
    ],
    surveys: [
      { id: 1, name: 'Clima', startsOn: null, endsOn: null, answered: 9, questions: [scale(9), scale(4)] },
      { id: 2, name: 'Pulso', startsOn: null, endsOn: null, answered: 4, questions: [scale(4)] },
    ],
  }

  const get = (as: Viewer, path: string) => {
    current = as
    return app.request(path)
  }
  const post = (as: Viewer, path: string, body: unknown) => {
    current = as
    return app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  }
  const statuses = async (path: string) =>
    Object.fromEntries(
      await Promise.all(
        names.map(async (name) => {
          const routed = new Hono<AuthEnv>()
          routed.use('*', async (c, next) => {
            c.set('viewer', viewers[name])
            await next()
          })
          routed.route('/', routes)
          return [name, (await routed.request(path)).status] as const
        }),
      ),
    )
  const allowed = async (path: string) =>
    Object.entries(await statuses(path))
      .filter(([, status]) => status === 200)
      .map(([name]) => name)
  let routes: Hono<AuthEnv>

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const vault = await createTestVault(pool)
    const core = new CoreStore(pool, vault)
    for (const [name, id] of [...Object.entries(people), ['former', formerId]] as [string, string][])
      await core.upsertPerson({
        id,
        name,
        preferredName: null,
        workEmail: `${name.toLowerCase()}@example.com`,
        positionId: null,
        teamId: null,
        leaderId: name === 'former' ? people.manager : (lines.get(id) ?? null),
        status: name === 'former' ? 'offboarded' : 'active',
        startDate: null,
        endDate: null,
      })
    routes = createPastReviewsModule({ pool, core, vault }).routes
    app = new Hono<AuthEnv>()
    app.use('*', async (c, next) => {
      c.set('viewer', current)
      await next()
    })
    app.route('/', routes)
  }, 60_000)

  afterAll(async () => {
    await close()
  })

  it('lets only the people team and admin import, and writes only when asked', async () => {
    for (const name of names) {
      const { status } = await post(viewers[name], '/import', payload)
      expect([name, status]).toEqual([name, ['peopleTeam', 'admin'].includes(name) ? 200 : 403])
    }
    expect((await (await get(viewers.peopleTeam, '/')).json()).reviews).toEqual([])
    expect((await post(viewers.admin, '/import', { source: 'other' })).status).toBe(400)
  })

  it('reports what came in, what stayed out and why, twice with the same result', async () => {
    const expected = {
      write: true,
      cycles: 1,
      reviews: { ready: 5, withoutPerson: 1, empty: 1, unknownCycle: 1 },
      feedbacks: { ready: 4, withoutPerson: 0, withoutText: 1 },
      surveys: { ready: 1, belowMinimum: 1, hiddenQuestions: 1 },
    }
    expect(await (await post(viewers.admin, '/import?write=true', payload)).json()).toEqual(expected)
    expect(await (await post(viewers.admin, '/import?write=true', payload)).json()).toEqual(expected)
    const { rows } = await pool.query('SELECT count(*)::int AS count FROM past_reviews')
    expect(rows[0]).toEqual({ count: 5 })
  })

  it('opens each review only for its readers', async () => {
    expect(await allowed('/reviews/1')).toEqual(['ceo', 'director', 'manager', 'analyst', 'peopleTeam'])
    expect(await allowed('/reviews/2')).toEqual(['peopleTeam'])
    expect(await allowed('/reviews/3')).toEqual(['peopleTeam'])
    expect(await allowed('/reviews/5')).toEqual(['ceo', 'director', 'manager', 'peopleTeam'])
    expect((await get(viewers.peopleTeam, '/reviews/x')).status).toBe(404)
  })

  it('lists for each role the same reviews it can open', async () => {
    const listed = async (name: Name) =>
      ((await (await get(viewers[name], '/')).json()) as { reviews: { id: number }[] }).reviews
        .map((item) => item.id)
        .sort()
    expect(await listed('peopleTeam')).toEqual([1, 2, 3, 4, 5])
    expect(await listed('manager')).toEqual([1, 5])
    expect(await listed('analyst')).toEqual([1])
    expect(await listed('peer')).toEqual([])
    expect(await listed('admin')).toEqual([])
    expect(await listed('payroll')).toEqual([])
  })

  it('names who wrote a comment only to the people team', async () => {
    const body = async (name: Name, id: number) => (await get(viewers[name], `/reviews/${id}`)).text()
    expect(await body('peopleTeam', 1)).toContain('secret-author')
    for (const name of ['analyst', 'manager', 'director', 'ceo'] as const) {
      const text = await body(name, 1)
      expect(text).toContain('comment-1')
      expect(text).not.toContain('secret-author')
    }
    expect(await body('peopleTeam', 4)).not.toContain('secret-author')
  })

  it('opens a feedback only for who gave, who received and the people team', async () => {
    expect(await allowed('/feedbacks/1')).toEqual(['analyst', 'peer', 'peopleTeam'])
    expect(await allowed('/feedbacks/3')).toEqual(['peer', 'peopleTeam'])
    expect(await allowed('/feedbacks/4')).toEqual(['peopleTeam'])
    const listed = async (as: Viewer) =>
      (await (await get(as, '/')).json()).feedbacks.map((item: { id: number }) => item.id).sort()
    expect(await listed(viewers.analyst)).toEqual([1, 2])
    expect(await listed(viewers.peer)).toEqual([1, 2, 3])
    expect(await listed(viewers.peopleTeam)).toEqual([1, 2, 3, 4])
    expect(await (await get(viewers.analyst, '/feedbacks/1')).json()).toMatchObject({
      feedback: { text: 'feedback-1', giver: { name: 'peer' }, hasText: true },
    })
    expect(await (await get(viewers.manager, '/')).json()).toMatchObject({ feedbacks: [], surveys: null })
  })

  describe('in each area of the menu', () => {
    const peopleTeamLeader = viewer(people.manager, 'people_team')
    const own = viewer(people.analyst, 'people_team')
    const listed = async (as: Viewer, scope: string) => {
      const body = await (await get(as, `/?scope=${scope}`)).json()
      const ids = (items: { id: number }[]) => items.map((item) => item.id).sort()
      return { reviews: ids(body.reviews), feedbacks: ids(body.feedbacks), surveys: body.surveys }
    }
    const status = async (as: Viewer, path: string) => (await get(as, path)).status
    const nothing = { reviews: [], feedbacks: [], surveys: null }

    it('lists in the own area only what is about the person, whatever the role', async () => {
      const mine = { reviews: [1], feedbacks: [1, 2], surveys: null }
      expect(await listed(viewers.analyst, 'mine')).toEqual(mine)
      expect(await listed(own, 'mine')).toEqual(mine)
      expect(await listed(viewers.peopleTeam, 'mine')).toEqual({ ...nothing, reviews: [4] })
      expect(await listed(viewers.peer, 'mine')).toEqual({ ...nothing, feedbacks: [1, 2, 3] })
      expect(await listed(viewers.manager, 'mine')).toEqual(nothing)
      expect(await listed(peopleTeamLeader, 'mine')).toEqual(nothing)
    })

    it('lists in the team area only the reviews of the people below, without feedbacks', async () => {
      const team = { ...nothing, reviews: [1, 5] }
      expect(await listed(viewers.manager, 'team')).toEqual(team)
      expect(await listed(peopleTeamLeader, 'team')).toEqual(team)
      expect(await listed(viewers.analyst, 'team')).toEqual(nothing)
      expect(await listed(viewers.peopleTeam, 'team')).toEqual(nothing)
    })

    it('keeps the company area as it was', async () => {
      const everything = await listed(viewers.peopleTeam, 'all')
      expect(everything).toMatchObject({ reviews: [1, 2, 3, 4, 5], feedbacks: [1, 2, 3, 4] })
      expect(everything.surveys).toHaveLength(1)
      expect(await listed(peopleTeamLeader, 'all')).toEqual(everything)
    })

    it('opens a record only in the area that lists it', async () => {
      expect(await status(peopleTeamLeader, '/reviews/1?scope=team')).toBe(200)
      expect(await status(peopleTeamLeader, '/reviews/1?scope=mine')).toBe(404)
      expect(await status(peopleTeamLeader, '/reviews/2?scope=team')).toBe(404)
      expect(await status(peopleTeamLeader, '/reviews/2')).toBe(200)
      expect(await status(own, '/reviews/1?scope=mine')).toBe(200)
      expect(await status(own, '/reviews/1?scope=team')).toBe(404)
      expect(await status(own, '/feedbacks/1?scope=mine')).toBe(200)
      expect(await status(own, '/feedbacks/1?scope=team')).toBe(404)
      expect(await status(own, '/feedbacks/4?scope=mine')).toBe(404)
      expect(await status(own, '/surveys/1?scope=mine')).toBe(404)
      expect(await status(own, '/surveys/1?scope=team')).toBe(404)
      expect(await status(own, '/surveys/1')).toBe(200)
    })

    it('never opens more than the viewer already reads', async () => {
      expect(await status(viewers.peer, '/reviews/5?scope=mine')).toBe(404)
      expect(await status(viewers.peer, '/reviews/1?scope=team')).toBe(404)
      expect(await status(viewers.analyst, '/feedbacks/3?scope=mine')).toBe(404)
    })

    it('hides who wrote a comment in the team area, as for any leader', async () => {
      expect(await (await get(peopleTeamLeader, '/reviews/1')).text()).toContain('secret-author')
      expect(await (await get(peopleTeamLeader, '/reviews/1?scope=team')).text()).not.toContain(
        'secret-author',
      )
    })

    it('refuses an unknown area', async () => {
      expect(await status(viewers.peopleTeam, '/?scope=company')).toBe(400)
      expect(await status(viewers.peopleTeam, '/reviews/1?scope=company')).toBe(400)
    })
  })

  it('shows surveys only to the people team and never a group below five', async () => {
    expect(await allowed('/surveys/1')).toEqual(['peopleTeam'])
    expect(await allowed('/surveys/2')).toEqual([])
    const { survey } = await (await get(viewers.peopleTeam, '/surveys/1')).json()
    expect(survey.questions).toMatchObject([{ score: 4 }, { answered: 0, score: null, options: [] }])
    expect(survey).not.toHaveProperty('content')
    for (const name of names.filter((item) => item !== 'peopleTeam'))
      expect((await (await get(viewers[name], '/')).json()).surveys).toBeNull()
  })

  it('keeps the texts sealed in the database and each read in the audit', async () => {
    const { rows } = await pool.query<{ content: string }>('SELECT content FROM past_reviews WHERE id = 1')
    expect(rows[0]?.content).not.toContain('comment-1')
    await pool.query('DELETE FROM read_audit')
    await get(viewers.manager, '/reviews/1')
    await get(viewers.peer, '/reviews/1')
    const { rows: audit } = await pool.query('SELECT viewer_id, subject_id, field, purpose FROM read_audit')
    expect(audit).toEqual([
      {
        viewer_id: people.manager,
        subject_id: people.analyst,
        field: 'past_review',
        purpose: 'past_reviews',
      },
    ])
  })
})
