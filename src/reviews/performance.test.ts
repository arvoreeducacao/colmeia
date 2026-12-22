import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFakeGateway } from '../agents/fake-gateway.js'
import type { ModelCall } from '../agents/gateway.js'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { createConversationsModule } from '../conversations/index.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { fixedLaunches } from '../launches/store.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from '../server/app.js'
import { SlackThreads } from '../slack/threads.js'
import { createReviewsModule, type ReviewsModule } from './index.js'
import { placementOf, starterModel } from './performance/model.js'

const config: Config = {
  port: 3000,
  baseUrl: 'https://people.example.com',
  sessionSecret: 'a'.repeat(32),
  google: {
    clientId: 'client-id',
    clientSecret: 'client-secret',
    allowedDomains: ['example.com'],
    callbackPath: '/auth/google/callback',
  },
  roleGrants: {},
}

const person = (id: string, name: string, leaderId: string | null, extra: Partial<Person> = {}): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: null,
  teamId: null,
  leaderId,
  status: 'active',
  startDate: '2024-03-04',
  endDate: null,
  ...extra,
})

const viewerOf = (personId: string, ...roles: Viewer['roles'][number][]): Viewer => ({
  personId,
  roles: ['employee', ...roles],
})

const cycleInput = {
  name: 'Avaliação 2026',
  periodStart: '2026-01-01',
  periodEnd: '2026-12-31',
  signBy: '2027-01-15',
  calibrationOn: '2027-01-18',
  conversationsBy: '2027-01-25',
}

const quote = 'Na ligação de terça você contornou o preço sem desconto. Faz igual na próxima.'

describe.skipIf(!testDatabaseUrl)('performance reviews', () => {
  let pool: Pool
  let close: () => Promise<void>
  let core: CoreStore
  let app: ReturnType<typeof createApp>
  let reviews: ReviewsModule
  let reviewsDeps: Parameters<typeof createReviewsModule>[0]
  let vault: Awaited<ReturnType<typeof createTestVault>>
  let sessions: SessionStore
  let clock = new Date('2026-06-01T12:00:00Z')
  const gateway = createFakeGateway()
  const sent: { userId: string; text: string }[] = []
  let cycleId = ''
  let brunaReview = ''

  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: {
        cookie: `colmeia_session=${(await sessions.create(as)).token}`,
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await response.text()
    return {
      status: response.status,
      body: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text,
    }
  }

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    vault = await createTestVault(pool)
    core = new CoreStore(pool, vault)
    sessions = new SessionStore(pool, () => clock.getTime())
    await core.upsertPerson(person(people.ceo, 'Ana', null))
    await core.upsertPerson(person(people.director, 'Diana', people.ceo))
    await core.upsertPerson(person(people.manager, 'Marcos', people.director))
    await core.upsertPerson(person(people.analyst, 'Bruna', people.manager, { startDate: '2026-03-02' }))
    await core.upsertPerson(person(people.peer, 'Caio', people.manager, { startDate: '2026-11-03' }))
    await core.upsertPerson(person(people.payroll, 'Rafa', people.manager, { startDate: '2026-08-03' }))
    await core.upsertPerson(person(people.peopleTeam, 'Lia', people.ceo))
    await core.upsertPerson(person(people.admin, 'Otto', people.ceo))
    await sessions.grantRole(people.peopleTeam, 'people_team')
    await sessions.grantRole(people.admin, 'admin')
    const conversations = createConversationsModule({
      launches: fixedLaunches({ feedback_confirmation: { enabled: false } }),
      pool,
      core,
      vault,
      gateway,
      now: () => clock,
      timeZone: 'America/Sao_Paulo',
    })
    reviewsDeps = {
      pool,
      core,
      vault,
      gateway,
      hiring: {
        applicationOf: async (personId) => (personId === people.analyst ? 'application-1' : null),
        evidence: async () => ({
          applicationId: 'application-1',
          openingTitle: 'SDR',
          screening: { score: 8.2, summary: 'Boa leitura do cliente.', criteria: [] },
          trials: [],
        }),
        partnerOf: async () => null,
      },
      activity: conversations.service,
      slack: {
        direct: {
          userByEmail: async (email) => `U-${email}`,
          direct: async (userId, message) => {
            sent.push({ userId, text: message.text })
            return { channel: `D-${userId}`, ts: String(sent.length) }
          },
        },
        threads: new SlackThreads(pool),
      },
      baseUrl: config.baseUrl,
      now: () => clock,
      timeZone: 'America/Sao_Paulo',
    }
    reviews = createReviewsModule(reviewsDeps)
    app = createApp({ config, core, sessions, conversations, reviews })
    await conversations.seedStarter()
    await conversations.service.publish(viewerOf(people.peopleTeam, 'people_team'))
    clock = new Date('2026-10-20T12:00:00Z')
    await conversations.service.ingest({
      source: 'recorder',
      externalId: 'meeting-1',
      startedAt: '2026-10-14T14:00:00Z',
      minutes: 30,
      participants: ['marcos@example.com', 'bruna@example.com'],
      findings: {
        criteria: [
          { key: 'result', met: true, note: 'Falou da meta do mês' },
          { key: 'agreement', met: true },
        ],
        feedbacks: [
          {
            from: 'marcos@example.com',
            to: 'bruna@example.com',
            quote,
            criteria: [{ key: 'example', met: true }],
          },
        ],
        agreements: ['Proposta para a rede até sexta'],
      },
    })
    await conversations.service.writeNote(viewerOf(people.peopleTeam, 'people_team'), {
      personId: people.analyst,
      heldWith: null,
      heldOn: '2026-09-01',
      kind: 'conversation',
      text: 'Pediu para assumir a carteira de redes.',
    })
    await pool.query(
      `INSERT INTO probation_periods (id, person_id, start_date, source) VALUES ($1, $2, '2026-08-03', 'people_team')`,
      ['00000000-0000-4000-8000-0000000000b1', people.payroll],
    )
    clock = new Date('2027-01-05T12:00:00Z')
  })

  afterAll(async () => {
    reviews.performance.stopTicker()
    reviews.probation.stopTicker()
    await close()
  })

  it('places a person from the levels of each axis', () => {
    const content = {
      criteria: [
        { key: 'result', level: 'above' as const, text: '' },
        { key: 'autonomy', level: 'meets' as const, text: '' },
        { key: 'collaboration', level: 'above' as const, text: '' },
        { key: 'communication', level: 'above' as const, text: '' },
      ],
      strongest: '',
      toDevelop: '',
    }
    expect(placementOf(starterModel, content)).toEqual({ performance: 'above', culture: 'above' })
    expect(placementOf(starterModel, { ...content, criteria: content.criteria.slice(0, 2) })).toBeNull()
  })

  it('proposes the next cycle to the people team while none is open or in draft', async () => {
    expect((await call(people.manager, 'GET', '/api/reviews/performance/cycles/proposal')).status).toBe(403)
    const proposed = await call(people.peopleTeam, 'GET', '/api/reviews/performance/cycles/proposal')
    expect(proposed.body.proposal).toMatchObject({
      year: 2026,
      periodStart: '2026-01-01',
      periodEnd: '2026-12-31',
      opensOn: '2027-01-05',
      signBy: '2027-01-26',
      calibrationOn: '2027-02-02',
      conversationsBy: '2027-02-16',
      minTenureDays: 90,
      model: starterModel,
      basedOn: null,
      preview: { inCycle: 5, reviewers: 3, excluded: { too_new: 1, probation: 1, no_leader: 1 } },
    })
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM performance_reviews')
    expect(rows[0]?.n).toBe(0)
  })

  it('lets only the people team create and change a cycle while it is not open', async () => {
    expect((await call(people.manager, 'POST', '/api/reviews/performance/cycles', cycleInput)).status).toBe(
      403,
    )
    expect(
      (
        await call(people.peopleTeam, 'POST', '/api/reviews/performance/cycles', {
          ...cycleInput,
          signBy: '2027-01-30',
        })
      ).status,
    ).toBe(400)
    const created = await call(people.peopleTeam, 'POST', '/api/reviews/performance/cycles', cycleInput)
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({ status: 'draft', minTenureDays: 90, model: starterModel })
    cycleId = created.body.id
    expect(
      (await call(people.peopleTeam, 'GET', '/api/reviews/performance/cycles/proposal')).body.proposal,
    ).toBeNull()
    const changed = await call(people.peopleTeam, 'PUT', `/api/reviews/performance/cycles/${cycleId}`, {
      ...cycleInput,
      name: 'Avaliação anual 2026',
    })
    expect(changed.body.name).toBe('Avaliação anual 2026')
  })

  it('opens the cycle with everyone in it, leaving out who is new, in probation or without a leader', async () => {
    gateway.answer('performance_review_draft', (modelCall: ModelCall<unknown>) => ({
      criteria: [
        { key: 'result', level: 'above', text: 'Bateu as metas combinadas no ano.', evidence: [1, 2] },
        { key: 'autonomy', level: 'meets', text: 'Resolve o que é dela.', evidence: [] },
        { key: 'collaboration', level: 'above', text: 'Ajuda quem chega.', evidence: [3, 99] },
        { key: 'communication', level: 'meets', text: 'Combina e cumpre.', evidence: [1] },
        { key: 'invented', level: 'above', text: 'x', evidence: [] },
      ],
      strongest: String(modelCall.prompt).includes(quote) ? 'Fecha sem desconto.' : 'Entrega com constância.',
      toDevelop: 'Negociar com rede grande.',
    }))
    const opened = await call(people.peopleTeam, 'POST', `/api/reviews/performance/cycles/${cycleId}/open`)
    expect(opened.status).toBe(200)
    const byPerson = new Map(
      opened.body.reviews.map((review: { person: { id: string } }) => [review.person.id, review]),
    )
    expect(byPerson.get(people.analyst)).toMatchObject({
      status: 'drafting',
      reviewer: { id: people.manager },
    })
    expect(byPerson.get(people.peer)).toMatchObject({ status: 'excluded', excludedReason: 'too_new' })
    expect(byPerson.get(people.payroll)).toMatchObject({ status: 'excluded', excludedReason: 'probation' })
    expect(byPerson.get(people.ceo)).toMatchObject({ status: 'excluded', excludedReason: 'no_leader' })
    expect(opened.body.counts).toMatchObject({ inCycle: 4, drafting: 4, excluded: 3 })
    expect(byPerson.has(people.peopleTeam)).toBe(false)
    brunaReview = (byPerson.get(people.analyst) as { id: string }).id
    expect(
      (await call(people.peopleTeam, 'POST', `/api/reviews/performance/cycles/${cycleId}/open`)).status,
    ).toBe(409)
    expect(
      (await call(people.peopleTeam, 'PUT', `/api/reviews/performance/cycles/${cycleId}`, cycleInput)).status,
    ).toBe(409)
  })

  it('shows a leader who is also in the people team only their own team when asked for it', async () => {
    const cycles = '/api/reviews/performance/cycles'
    await sessions.grantRole(people.director, 'people_team')
    try {
      const ids = (body: { reviews: { person: { id: string } }[] }) =>
        new Set(body.reviews.map((review) => review.person.id))
      const all = await call(people.director, 'GET', `${cycles}/${cycleId}`)
      const team = await call(people.director, 'GET', `${cycles}/${cycleId}?scope=team`)
      expect(ids(all.body).has(people.admin)).toBe(true)
      expect(ids(team.body).has(people.admin)).toBe(false)
      expect(ids(team.body).has(people.director)).toBe(false)
      expect(ids(team.body).has(people.manager)).toBe(true)
      expect(ids(team.body).has(people.analyst)).toBe(true)
      expect(team.body.late).toEqual([])
      const listed = await call(people.director, 'GET', `${cycles}?scope=team`)
      expect(listed.body.map((cycle: { id: string }) => cycle.id)).toEqual([cycleId])
      expect((await call(people.peopleTeam, 'GET', `${cycles}?scope=team`)).body).toEqual([])
      expect((await call(people.peopleTeam, 'GET', `${cycles}/${cycleId}?scope=team`)).status).toBe(404)
      expect((await call(people.peopleTeam, 'GET', `${cycles}/${cycleId}?scope=other`)).status).toBe(400)
    } finally {
      await sessions.revokeRole(people.director, 'people_team')
    }
  })

  it('drafts each review from the year of evidence and tells each leader once', async () => {
    await reviews.performance.tick()
    const prompt = String(gateway.calls.find((modelCall) => String(modelCall.prompt).includes(quote))?.prompt)
    expect(prompt).toContain('one_on_one on 2026-10-14 with the leader. Criteria met:')
    expect(prompt).toContain('Proposta para a rede até sexta')
    expect(prompt).toContain('Pediu para assumir a carteira de redes.')
    expect(prompt).toContain('Hiring for SDR: screening 8.2 of 10')
    expect(prompt).not.toContain('Bruna')
    const cycle = await call(people.peopleTeam, 'GET', `/api/reviews/performance/cycles/${cycleId}`)
    expect(cycle.body.counts).toMatchObject({ drafting: 0, toSign: 4 })
    const toMarcos = sent.filter((message) => message.userId === 'U-marcos@example.com')
    expect(toMarcos).toEqual([
      {
        userId: 'U-marcos@example.com',
        text: `Oi, Marcos! Os rascunhos da Avaliação anual 2026 do seu time estão prontos (1 pessoa). Revise, ajuste e assine até 15/1: <${config.baseUrl}/reviews/cycles/${cycleId}|abrir na Colmeia>.`,
      },
    ])
    await reviews.performance.tick()
    expect(sent.filter((message) => message.userId === 'U-marcos@example.com')).toHaveLength(1)
    const { rows } = await pool.query('SELECT draft, content FROM performance_reviews WHERE id = $1', [
      brunaReview,
    ])
    expect(rows[0]?.draft).toMatch(/^enx1\./)
    expect(rows[0]?.content).toMatch(/^enx1\./)
  })

  it('sends an untouched draft that leveled a criterion without evidence back to the AI once', async () => {
    const ref = (field: string) => ({
      subject: { kind: 'person' as const, id: people.analyst },
      field,
      tier: 'development' as const,
      scope: brunaReview,
    })
    const oldDraft = {
      criteria: starterModel.criteria.map((criterion) => ({
        key: criterion.key,
        level: 'meets',
        text: "Sem evidências, o nível fica em 'meets'.",
        evidence: [],
      })),
      strongest: 'Não há evidências.',
      toDevelop: 'Não há evidências.',
    }
    const oldContent = {
      criteria: oldDraft.criteria.map(({ key, level, text }) => ({ key, level, text })),
      strongest: oldDraft.strongest,
      toDevelop: oldDraft.toDevelop,
    }
    const write = async (content: unknown) =>
      pool.query(
        "UPDATE performance_reviews SET status = 'to_sign', draft = $2, content = $3 WHERE id = $1",
        [
          brunaReview,
          await vault.seal(ref('performance_review_draft'), JSON.stringify(oldDraft)),
          await vault.seal(ref('performance_review_content'), JSON.stringify(content)),
        ],
      )
    const review = () => call(people.manager, 'GET', `/api/reviews/performance/${brunaReview}`)

    await write({ ...oldContent, toDevelop: 'Escrito pela liderança.' })
    await createReviewsModule(reviewsDeps).performance.tick()
    expect((await review()).body).toMatchObject({
      status: 'to_sign',
      content: { toDevelop: 'Escrito pela liderança.' },
    })

    await write(oldContent)
    await createReviewsModule(reviewsDeps).performance.tick()
    const redrafted = (await review()).body
    expect(redrafted.status).toBe('to_sign')
    expect(redrafted.content.criteria.map((criterion: { level: string | null }) => criterion.level)).toEqual([
      'above',
      null,
      'above',
      'meets',
    ])
    expect(sent.filter((message) => message.userId === 'U-marcos@example.com')).toHaveLength(1)
  })

  it('chases each leader before the deadline and after it, and shows the people team who is late', async () => {
    const toMarcos = () => sent.filter((message) => message.userId === 'U-marcos@example.com')
    clock = new Date('2027-01-11T12:00:00Z')
    await reviews.performance.tick()
    expect(toMarcos()).toHaveLength(1)
    clock = new Date('2027-01-12T12:00:00Z')
    await reviews.performance.tick()
    await reviews.performance.tick()
    expect(toMarcos().slice(1)).toEqual([
      {
        userId: 'U-marcos@example.com',
        text: `Oi, Marcos! Na Avaliação anual 2026, falta 1 avaliação do seu time para assinar até 15/1. Os rascunhos já estão prontos: <${config.baseUrl}/reviews/cycles/${cycleId}|abrir na Colmeia>.`,
      },
    ])
    const path = `/api/reviews/performance/cycles/${cycleId}`
    expect((await call(people.peopleTeam, 'GET', path)).body.late).toEqual([])
    clock = new Date('2027-01-16T12:00:00Z')
    await reviews.performance.tick()
    expect(toMarcos().at(-1)?.text).toBe(
      `Oi, Marcos! O prazo da Avaliação anual 2026 era 15/1 e ainda falta 1 avaliação do seu time. O time de Gente calibra em 18/1: <${config.baseUrl}/reviews/cycles/${cycleId}|abrir na Colmeia>.`,
    )
    expect(toMarcos()).toHaveLength(3)
    const late = (await call(people.peopleTeam, 'GET', path)).body.late
    expect(late).toContainEqual({
      reviewer: { id: people.manager, name: 'Marcos', preferredName: null },
      toSign: 1,
    })
    expect((await call(people.manager, 'GET', path)).body.late).toEqual([])
    clock = new Date('2027-01-05T12:00:00Z')
  })

  it('shows the 1:1 quote only to who was in it, and the review to nobody below or beside', async () => {
    const path = `/api/reviews/performance/${brunaReview}`
    const asLeader = await call(people.manager, 'GET', path)
    expect(asLeader.status).toBe(200)
    expect(asLeader.body).toMatchObject({
      status: 'to_sign',
      canEdit: true,
      canSign: true,
      canCalibrate: false,
      suggestion: { strongest: 'Fecha sem desconto.' },
      content: { strongest: 'Fecha sem desconto.' },
    })
    const result = asLeader.body.suggestion.criteria[0]
    expect(result.evidence.map((item: { label: string }) => item.label)).toEqual([
      '1:1 · 14/10',
      'Feedback · 14/10',
    ])
    expect(result.evidence[1].quote).toBe(quote)
    expect(asLeader.body.suggestion.criteria[1]).toEqual({
      key: 'autonomy',
      level: null,
      text: '',
      evidence: [],
    })
    expect(asLeader.body.content.criteria[1]).toEqual({ key: 'autonomy', level: null, text: '' })
    expect(asLeader.body.suggestion.criteria[2].evidence.map((item: { kind: string }) => item.kind)).toEqual([
      'note',
    ])
    expect(asLeader.body.suggestion.criteria.map((criterion: { key: string }) => criterion.key)).toEqual([
      'result',
      'autonomy',
      'collaboration',
      'communication',
    ])
    for (const id of [people.director, people.peopleTeam]) {
      const other = await call(id, 'GET', path)
      expect(other.status).toBe(200)
      expect(other.body.suggestion.criteria[0].evidence[1]).toMatchObject({
        label: 'Feedback · 14/10',
        quote: null,
      })
    }
    expect((await call(people.peopleTeam, 'GET', path)).body.canEdit).toBe(false)
    expect((await call(people.director, 'GET', path)).body.canEdit).toBe(true)
    for (const id of [people.analyst, people.peer, people.admin]) {
      expect((await call(id, 'GET', path)).status).toBe(403)
    }
    expect((await call(people.peer, 'GET', '/api/reviews/performance/cycles')).body).toEqual([])
    expect((await call(people.manager, 'GET', '/api/reviews/performance/cycles')).body).toHaveLength(1)
    const managerCycle = await call(people.manager, 'GET', `/api/reviews/performance/cycles/${cycleId}`)
    expect(
      managerCycle.body.reviews.map((review: { person: { id: string } }) => review.person.id).sort(),
    ).toEqual([people.analyst, people.payroll, people.peer].sort())
  })

  it('lets the leader edit and sign, and writes the signature on the timeline', async () => {
    const path = `/api/reviews/performance/${brunaReview}`
    const edited = {
      criteria: [
        { key: 'result', level: 'above', text: 'Bateu as metas combinadas no ano.' },
        { key: 'autonomy', level: 'meets', text: 'Resolve o que é dela.' },
        { key: 'collaboration', level: 'above', text: 'Ajuda quem chega.' },
        { key: 'communication', level: null, text: '' },
      ],
      strongest: 'Fecha sem desconto.',
      toDevelop: 'Negociar com rede grande.',
    }
    expect((await call(people.peopleTeam, 'PUT', path, edited)).status).toBe(403)
    expect(
      (await call(people.manager, 'PUT', path, { ...edited, criteria: edited.criteria.slice(0, 3) })).status,
    ).toBe(400)
    const saved = await call(people.manager, 'PUT', path, edited)
    expect(saved.body.content.criteria[3]).toEqual({ key: 'communication', level: null, text: '' })
    expect(saved.body.suggestion.criteria[3].level).toBe('meets')
    expect((await call(people.manager, 'POST', `${path}/sign`)).status).toBe(400)
    edited.criteria[3] = { key: 'communication', level: 'above', text: 'Diz o que pensa.' }
    await call(people.manager, 'PUT', path, edited)
    const signed = await call(people.manager, 'POST', `${path}/sign`)
    expect(signed.body).toMatchObject({
      status: 'signed',
      signedBy: { id: people.manager },
      placement: { proposed: { performance: 'above', culture: 'above' }, calibrated: null },
      canEdit: false,
    })
    expect((await call(people.manager, 'POST', `${path}/sign`)).status).toBe(409)
    const { rows } = await pool.query(
      "SELECT summary, tier FROM timeline_events WHERE person_id = $1 AND type = 'review_signed'",
      [people.analyst],
    )
    expect(rows).toEqual([{ summary: 'Avaliação assinada · Avaliação anual 2026', tier: 'development' }])
  })

  it('lets the people team calibrate and close, and shows the person the review without the placement', async () => {
    const path = `/api/reviews/performance/${brunaReview}`
    const cell = { performance: 'meets', culture: 'above' }
    expect((await call(people.manager, 'PUT', `${path}/placement`, cell)).status).toBe(403)
    const calibrated = await call(people.peopleTeam, 'PUT', `${path}/placement`, cell)
    expect(calibrated.body.placement).toEqual({
      proposed: { performance: 'above', culture: 'above' },
      calibrated: cell,
    })
    expect((await call(people.manager, 'DELETE', `${path}/placement`)).status).toBe(403)
    const undone = await call(people.peopleTeam, 'DELETE', `${path}/placement`)
    expect(undone.body).toMatchObject({
      placement: { proposed: { performance: 'above', culture: 'above' }, calibrated: null },
      calibratedBy: null,
    })
    await call(people.peopleTeam, 'PUT', `${path}/placement`, cell)
    const cycle = await call(people.peopleTeam, 'GET', `/api/reviews/performance/cycles/${cycleId}`)
    expect(cycle.body.reviews.find((review: { id: string }) => review.id === brunaReview)).toMatchObject({
      placement: cell,
      status: 'signed',
    })
    expect((await call(people.analyst, 'GET', '/api/reviews/performance/mine')).body).toEqual([])
    expect((await call(people.peopleTeam, 'POST', `${path}/close`)).body.status).toBe('closed')
    const mine = await call(people.analyst, 'GET', '/api/reviews/performance/mine')
    expect(mine.body).toHaveLength(1)
    expect(mine.body[0]).toMatchObject({
      cycle: { name: 'Avaliação anual 2026' },
      strongest: 'Fecha sem desconto.',
      toDevelop: 'Negociar com rede grande.',
    })
    expect(mine.body[0].criteria[0]).toMatchObject({ key: 'result', name: 'Resultado', level: 'above' })
    expect(mine.body[0].criteria[0].evidence[1].quote).toBe(quote)
    expect(JSON.stringify(mine.body)).not.toContain('placement')
    expect(JSON.stringify(mine.body)).not.toContain('calibrated')
    const calibration = `/api/reviews/performance/cycles/${cycleId}/calibration`
    expect((await call(people.manager, 'GET', calibration)).status).toBe(403)
    expect((await call(people.peopleTeam, 'GET', calibration)).body).toEqual([])
    const closed = await call(people.peopleTeam, 'POST', `/api/reviews/performance/cycles/${cycleId}/close`)
    expect(closed.body.status).toBe('closed')
  })

  it('runs a self review when the cycle asks for one: drafts it, tells and chases the person, and shows it to the leader', async () => {
    const proposal = await call(people.peopleTeam, 'GET', '/api/reviews/performance/cycles/proposal')
    expect(proposal.body.proposal.selfReview).toBe(true)
    const created = await call(people.peopleTeam, 'POST', '/api/reviews/performance/cycles', {
      ...cycleInput,
      name: 'Avaliação 180',
      periodStart: '2026-07-01',
      selfReview: true,
    })
    expect(created.body.selfReview).toBe(true)
    const selfCycle = created.body.id as string
    const opened = await call(people.peopleTeam, 'POST', `/api/reviews/performance/cycles/${selfCycle}/open`)
    const bruna = opened.body.reviews.find(
      (review: { person: { id: string } }) => review.person.id === people.analyst,
    )
    expect(bruna.selfStatus).toBe('drafting')
    expect(
      opened.body.reviews.find((review: { person: { id: string } }) => review.person.id === people.peer)
        .selfStatus,
    ).toBeNull()
    gateway.answer('performance_self_review_draft', () => ({
      criteria: starterModel.criteria.map((criterion) => ({
        key: criterion.key,
        level: 'below',
        text: 'Eu ainda estou aprendendo isso.',
        evidence: [1],
      })),
      strongest: 'Eu escuto bem o cliente.',
      toDevelop: 'Quero negociar com rede grande.',
    }))
    await reviews.performance.tick()
    const selfPrompts = gateway.calls
      .filter((modelCall) => modelCall.feature === 'performance_self_review_draft')
      .map((modelCall) => String(modelCall.prompt))
    expect(selfPrompts.some((prompt) => prompt.includes('Proposta para a rede até sexta'))).toBe(true)
    expect(selfPrompts.join('\n')).not.toContain('Pediu para assumir a carteira de redes.')
    expect(selfPrompts.join('\n')).not.toContain('Hiring for SDR')
    const toBruna = () => sent.filter((message) => message.userId === 'U-bruna@example.com')
    expect(toBruna()).toEqual([
      {
        userId: 'U-bruna@example.com',
        text: `Oi, Bruna! A Avaliação 180 começou e a IA já escreveu um rascunho da sua autoavaliação, a partir das suas conversas e feedbacks do período. Revise, ajuste e assine até 15/1: <${config.baseUrl}/me/reviews|abrir na Colmeia>.`,
      },
    ])
    await reviews.performance.tick()
    expect(toBruna()).toHaveLength(1)

    const mine = await call(people.analyst, 'GET', '/api/reviews/performance/self')
    expect(mine.body).toHaveLength(1)
    expect(mine.body[0]).toMatchObject({
      id: bruna.id,
      status: 'to_sign',
      canEdit: true,
      suggestion: { strongest: 'Eu escuto bem o cliente.' },
      content: { strongest: 'Eu escuto bem o cliente.' },
    })
    const leaderPath = `/api/reviews/performance/${bruna.id}`
    expect((await call(people.manager, 'GET', leaderPath)).body.selfReview).toBeNull()
    const selfPath = `/api/reviews/performance/self/${bruna.id}`
    const content = { ...mine.body[0].content, toDevelop: 'Quero fechar a primeira rede.' }
    expect((await call(people.manager, 'PUT', selfPath, content)).status).toBe(403)
    expect((await call(people.manager, 'POST', `${selfPath}/sign`)).status).toBe(403)
    expect((await call(people.analyst, 'PUT', selfPath, content)).body.content.toDevelop).toBe(
      'Quero fechar a primeira rede.',
    )

    clock = new Date('2027-01-12T12:00:00Z')
    await reviews.performance.tick()
    expect(toBruna().at(-1)?.text).toBe(
      `Oi, Bruna! Sua autoavaliação da Avaliação 180 fecha em 15/1. O rascunho já está pronto: <${config.baseUrl}/me/reviews|abrir na Colmeia>.`,
    )
    expect(toBruna()).toHaveLength(2)

    const signed = await call(people.analyst, 'POST', `${selfPath}/sign`)
    expect(signed.body).toMatchObject({ status: 'signed', canEdit: false })
    expect((await call(people.analyst, 'PUT', selfPath, content)).status).toBe(409)
    clock = new Date('2027-01-16T12:00:00Z')
    await reviews.performance.tick()
    expect(toBruna()).toHaveLength(2)

    const asLeader = await call(people.manager, 'GET', leaderPath)
    expect(asLeader.body.selfReview.content.toDevelop).toBe('Quero fechar a primeira rede.')
    expect(asLeader.body.selfReview.content.criteria[0].level).toBe('below')
    const leaderContent = asLeader.body.content
    await call(people.manager, 'PUT', leaderPath, {
      ...leaderContent,
      criteria: leaderContent.criteria.map((criterion: { level: string | null }) => ({
        ...criterion,
        level: criterion.level ?? 'above',
      })),
    })
    expect((await call(people.manager, 'POST', `${leaderPath}/sign`)).status).toBe(200)
    const calibration = await call(
      people.peopleTeam,
      'GET',
      `/api/reviews/performance/cycles/${selfCycle}/calibration`,
    )
    expect(calibration.body).toContainEqual({
      kind: 'self_gap',
      reviewIds: [bruna.id],
      proposed: { performance: 'above', culture: 'above' },
      self: { performance: 'below', culture: 'below' },
    })
    clock = new Date('2027-01-05T12:00:00Z')
  })
})
