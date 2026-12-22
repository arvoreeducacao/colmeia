import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { internalMatchesSchema, talentPoolSchema } from '../../../web/src/features/recruiting/api/schemas.js'
import type { ModelCall } from '../../agents/gateway.js'
import { people } from '../../core/fixtures.js'
import type { CoreStore } from '../../core/store.js'
import { testDatabaseUrl } from '../../db/test-database.js'
import type { SlackDirect } from '../../slack/web-api.js'
import { candidate, createHarness, type Harness } from '../test-harness.js'
import { keptFor, lateStageIndex, monthsBetween } from './service.js'

const positions = {
  sales: '10000000-0000-4000-8000-000000000001',
  ops: '10000000-0000-4000-8000-000000000002',
  people: '10000000-0000-4000-8000-000000000003',
}

const refOf = (prompt: string, text: string) => {
  const line = prompt.split('\n').find((row) => row.includes(text))
  return line?.match(/- (p\d+):/)?.[1] ?? 'p99'
}

describe.skipIf(!testDatabaseUrl)('internal matches and the talent pool', () => {
  let h: Harness
  let core: CoreStore
  let opening: { id: string; slug: string }
  let sent: { user: string; text: string }[]
  const direct: SlackDirect = {
    userByEmail: async (email) => `U-${email}`,
    direct: async (user, message) => {
      sent.push({ user, text: message.text ?? '' })
      return { channel: 'D1', ts: '1' }
    },
  }
  let round = 0

  beforeAll(async () => {
    h = await createHarness(
      {},
      { sourcing: { baseUrl: 'https://people.example.com', secret: 's'.repeat(32), searchOnOpen: false } },
    )
    core = h.recruiting.context.deps.core
    await core.upsertPosition({
      id: positions.sales,
      title: 'Analista de Vendas',
      level: 'Pleno',
      track: 'individual',
    })
    await core.upsertPosition({
      id: positions.ops,
      title: 'Analista de Operações',
      level: null,
      track: 'individual',
    })
    await core.upsertPosition({
      id: positions.people,
      title: 'Analista de Gente',
      level: null,
      track: 'individual',
    })
    const set = async (id: string, startDate: string, positionId: string | null) => {
      const person = await core.getPerson(id)
      if (person) await core.upsertPerson({ ...person, startDate, positionId })
    }
    await set(people.analyst, '2024-02-01', positions.sales)
    await set(people.peer, '2026-09-01', positions.ops)
    await set(people.director, '2023-03-01', positions.ops)
    await set(people.peopleTeam, '2022-05-01', positions.people)
    await set(people.ceo, '2020-01-01', null)
    h.recruiting.internal.connect({
      signals: {
        inProbation: async (personId) => personId === people.director,
        lastReview: async (personId) =>
          personId === people.analyst
            ? {
                cycle: 'Ciclo 2026',
                signedAt: '2026-07-01T00:00:00Z',
                performance: 'above',
                culture: 'meets',
                strongest: 'Organiza a cadência de ligações do time.',
              }
            : null,
        aims: async (personId) => (personId === people.analyst ? ['Liderar a prospecção de escolas'] : []),
      },
      direct,
    })
    h.gateway.answer('recruiting.internal_match', (call: ModelCall<unknown>) => ({
      picks: [
        {
          ref: refOf(call.prompt, 'Analista de Vendas'),
          why: 'O PDI aponta para prospecção e a última avaliação destaca a cadência de ligações.',
          evidence: [
            { kind: 'development', text: 'Meta do PDI: liderar a prospecção de escolas' },
            { kind: 'review', text: 'Ponto forte: organiza a cadência de ligações do time' },
          ],
          message: 'A vaga de SDR conversa com o que você vem construindo. Quer bater um papo reservado?',
          leaderNote: 'Queremos convidar para conversar sobre a vaga de SDR. Algo que devemos saber antes?',
        },
        {
          ref: refOf(call.prompt, 'Analista de Gente'),
          why: 'Pessoa jovem e com energia para a vaga.',
          evidence: [{ kind: 'tenure', text: 'Quatro anos de casa' }],
          message: 'Quer conversar?',
          leaderNote: 'Podemos convidar?',
        },
      ],
    }))
    h.gateway.answer('recruiting.talent_pool', (call: ModelCall<unknown>) => ({
      picks: [
        { ref: call.prompt.match(/- (c\d+):/)?.[1] ?? 'c1', why: 'Foi longe na vaga anterior de SDR.' },
      ],
    }))
    h.gateway.answer('recruiting.sourcing_outreach', {
      subject: 'Uma vaga nova de SDR',
      opening: 'Oi! Lembramos da sua candidatura e pensamos em você para esta vaga.',
    })
  })

  beforeEach(async () => {
    round += 1
    sent = []
    await h.pool.query('DELETE FROM recruiting_internal_matches')
    await h.pool.query('DELETE FROM recruiting_internal_checks')
    await h.pool.query('DELETE FROM recruiting_prospects')
    opening = await h.openOpening()
  })

  afterAll(() => h.close())

  const list = (as: string = people.peopleTeam) =>
    h.call(as, 'GET', `/openings/${opening.id}/internal-matches`)

  it('proposes internal people with evidence and drops picks that cite a protected trait', async () => {
    const stored = await h.recruiting.store.getOpening(opening.id)
    expect(await h.recruiting.internal.matchOpening(stored as never)).toBe(1)
    const call = h.gateway.calls.findLast((item) => item.feature === 'recruiting.internal_match')
    expect(call?.prompt).toContain('Liderar a prospecção de escolas')
    expect(call?.prompt).not.toContain('Davi')
    expect(call?.prompt).not.toContain('Analista de Operações')
    const response = await list()
    expect(response.status).toBe(200)
    expect(internalMatchesSchema.parse(response.body).matches).toHaveLength(1)
    const match = response.body.matches[0]
    expect(match.person.name).toBe('Davi')
    expect(match.person.position).toBe('Analista de Vendas')
    expect(match.leader.name).toBe('Otavio')
    expect(match.evidence[0].kind).toBe('development')
    expect(match.aiWritten).toEqual({ message: true, leaderNote: true })
    expect(sent).toHaveLength(0)
  })

  it('keeps internal names away from the leader of the opening', async () => {
    expect((await list(people.manager)).status).toBe(403)
  })

  it('tells the leader first and then invites the person, only after the people team approves', async () => {
    const stored = await h.recruiting.store.getOpening(opening.id)
    await h.recruiting.internal.matchOpening(stored as never)
    const match = (await list()).body.matches[0]
    const edited = await h.call(people.peopleTeam, 'PUT', `/internal-matches/${match.id}`, {
      message: 'Texto revisto por Gente.',
    })
    expect(edited.body.matches[0].aiWritten.message).toBe(false)
    expect(sent).toHaveLength(0)
    const invited = await h.call(people.peopleTeam, 'POST', `/internal-matches/${match.id}/invite`, {
      message: 'Texto revisto por Gente.',
      leaderNote: 'Vamos convidar para conversar.',
    })
    expect(invited.status).toBe(200)
    expect(sent.map((item) => item.user)).toEqual(['U-otavio@example.com', 'U-davi@example.com'])
    expect(sent[1]?.text).toBe('Oi, Davi! Texto revisto por Gente.')
    expect(invited.body.matches[0]).toMatchObject({ status: 'invited', sentVia: 'slack', leaderTold: true })
    const again = await h.call(people.peopleTeam, 'POST', `/internal-matches/${match.id}/invite`, {
      message: 'De novo',
      leaderNote: null,
    })
    expect(again.status).toBe(409)
    expect(sent).toHaveLength(2)
  })

  it('lets the people team skip a name and undo it', async () => {
    const stored = await h.recruiting.store.getOpening(opening.id)
    await h.recruiting.internal.matchOpening(stored as never)
    const match = (await list()).body.matches[0]
    const dismissed = await h.call(people.peopleTeam, 'POST', `/internal-matches/${match.id}/dismiss`)
    expect(dismissed.body.matches).toHaveLength(0)
    const restored = await h.call(people.peopleTeam, 'POST', `/internal-matches/${match.id}/restore`)
    expect(restored.body.matches[0].status).toBe('proposed')
    expect((await h.call(people.manager, 'POST', `/internal-matches/${match.id}/dismiss`)).status).toBe(403)
  })

  it('turns a past candidate who went far into a prospect that waits for approval', async () => {
    const earlier = await h.openOpening()
    const email = `rita.past${round}@example.org`
    expect((await h.apply(earlier.slug, candidate('Rita Lopes', email))).status).toBe(202)
    const applicationId = await h.applicationIdOf(email)
    await h.recruiting.store.updateApplication(applicationId, {
      status: 'rejected',
      stage: 'people_interview',
      rejectedStage: 'people_interview',
      rejectionReason: 'Outra pessoa tinha mais tempo de casa em escolas.',
    })
    const before = await h.call(people.peopleTeam, 'GET', '/talent-pool?q=rita')
    expect(before.body.entries).toHaveLength(0)
    const pending = await h.recruiting.store.getOpening(opening.id)
    expect(await h.recruiting.internal.poolOpening(pending as never)).toBe(0)
    await h.pool.query('DELETE FROM recruiting_internal_checks')
    await h.pool.query('UPDATE recruiting_applications SET contact_consent_at = now() WHERE id = $1', [
      applicationId,
    ])
    const pool = await h.call(people.peopleTeam, 'GET', '/talent-pool?q=rita')
    expect(pool.status).toBe(200)
    expect(talentPoolSchema.parse(pool.body).canPropose).toBe(true)
    expect(pool.body.entries.map((entry: { name: string }) => entry.name)).toContain('Rita Lopes')
    expect((await h.call(people.manager, 'GET', '/talent-pool')).status).toBe(403)

    const stored = await h.recruiting.store.getOpening(opening.id)
    expect(await h.recruiting.internal.poolOpening(stored as never)).toBe(1)
    const prospects = await h.recruiting.prospects.list({ openingId: opening.id })
    const rita = prospects.find((prospect) => prospect.name === 'Rita Lopes')
    expect(rita).toMatchObject({ foundVia: 'past_candidate', status: 'found', hasEmail: true })
    await h.call(people.manager, 'PUT', `/openings/${opening.id}/setup/message-approval`, {
      kind: 'outreach',
      required: false,
    })
    const open = await h.recruiting.store.getOpening(opening.id)
    expect(await h.recruiting.sourcing?.contactOnItsOwn(open as never)).toBe(0)

    const again = await h.call(people.peopleTeam, 'POST', `/talent-pool/${applicationId}/propose`, {
      openingId: opening.id,
    })
    expect(again.status).toBe(409)
  })
})

describe('talent pool rules', () => {
  const stages = [
    'screening',
    'assessment',
    'conversation',
    'people_interview',
    'leader_interview',
    'offer',
  ].map((key) => ({ key, name: key }))
  const opening = { stages } as never
  const application = (changes: Record<string, unknown>) =>
    ({
      status: 'rejected',
      stage: 'screening',
      rejectedStage: null,
      score: null,
      contactConsentAt: '2026-01-10T00:00:00.000Z',
      ...changes,
    }) as never

  it('keeps people who agreed to other openings and went past the conversation or scored high', () => {
    expect(lateStageIndex(opening)).toBe(3)
    expect(keptFor(opening, application({ rejectedStage: 'people_interview' }))).toBe('late_stage')
    expect(keptFor(opening, application({ rejectedStage: 'conversation', score: 8 }))).toBe('high_score')
    expect(keptFor(opening, application({ rejectedStage: 'conversation', score: 6 }))).toBeNull()
    expect(keptFor(opening, application({ status: 'hired', rejectedStage: 'offer' }))).toBeNull()
    expect(keptFor(opening, application({ rejectedStage: 'offer', contactConsentAt: null }))).toBeNull()
  })

  it('counts whole months of tenure', () => {
    expect(monthsBetween('2025-12-16', new Date('2026-12-16T13:00:00Z'))).toBe(12)
    expect(monthsBetween('2027-01-01', new Date('2026-12-16T13:00:00Z'))).toBe(0)
  })
})
