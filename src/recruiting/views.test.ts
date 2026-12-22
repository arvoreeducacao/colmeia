import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  applicationSchema,
  openingDetailSchema,
  openingSetupSchema,
  openingsListSchema,
} from '../../web/src/features/recruiting/api/schemas.js'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { SUMMARY_MAX, shorten } from './context.js'
import { candidate, createHarness, type Harness, NOW } from './test-harness.js'
import { decisionId } from './views.js'

describe('shorten', () => {
  it('keeps short text and cuts long text at a word with an ellipsis', () => {
    expect(shorten('Rui: Triagem', SUMMARY_MAX)).toBe('Rui: Triagem')
    expect(shorten('Não há evidência de vendas, nem de rotina comercial.', 30)).toBe(
      'Não há evidência de vendas…',
    )
  })
})

describe('decision ids', () => {
  it('are stable uuids per decision', () => {
    expect(decisionId('approve:a')).toBe(decisionId('approve:a'))
    expect(decisionId('approve:a')).not.toBe(decisionId('approve:b'))
    expect(decisionId('approve:a')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    )
  })
})

describe.skipIf(!testDatabaseUrl)('the funnel screens client against the API', () => {
  let h: Harness
  let openingId: string
  let slug: string
  const ids: Record<string, string> = {}

  const detail = async (viewer: string) =>
    openingDetailSchema.parse((await h.call(viewer, 'GET', `/openings/${openingId}`)).body)

  beforeAll(async () => {
    h = await createHarness()
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('shows the agent questions as decisions for who asked, and an answer drafts the opening', async () => {
    const requested = await h.call(people.manager, 'POST', '/requests', { text: 'Preciso de um SDR júnior.' })
    openingId = requested.body.opening.id
    const drafts = openingsListSchema.parse(
      (await h.call(people.manager, 'GET', '/openings?status=draft')).body,
    )
    expect(drafts.counts).toEqual({ open: 0, draft: 1, closed: 0 })
    expect(drafts.openings[0]?.now).toEqual({
      kind: 'waiting_on_you',
      summary: '1 pergunta da IA espera resposta',
    })
    const [question] = (await detail(people.manager)).decisions
    expect(question).toMatchObject({
      title: 'Quantos dias no escritório?',
      options: [
        { id: '0', label: '2', primary: true },
        { id: '1', label: '3', primary: false },
        { id: '2', label: '5', primary: false },
      ],
    })
    const id = question?.id as string
    expect((await h.call(people.peer, 'POST', `/decisions/${id}`, { optionId: '1' })).status).toBe(404)
    expect((await h.call(people.manager, 'POST', `/decisions/${id}`, { optionId: '9' })).status).toBe(400)
    expect((await h.call(people.manager, 'POST', `/decisions/${id}`, { optionId: '1' })).status).toBe(200)
    const draftCall = h.gateway.calls.find((c) => c.feature === 'recruiting.opening_draft')
    expect(draftCall?.prompt).toContain('Quantos dias no escritório? -> 3')
    expect((await detail(people.manager)).decisions).toEqual([])
  })

  it('lets the people team ask for changes in the box and open the opening from its decision', async () => {
    const [approval] = (await detail(people.peopleTeam)).decisions
    expect(approval?.options).toEqual([{ id: 'approve', label: 'Abrir a vaga', primary: true }])
    expect(approval?.brief).toEqual({
      summary: 'Você abre conversas com escolas e marca a primeira reunião do time comercial.',
      workplace: { mode: 'hybrid', city: 'Rio de Janeiro', onsiteDays: 3 },
      contract: 'clt',
      listed: expect.any(Boolean),
    })
    const asked = await h.call(people.peopleTeam, 'POST', `/openings/${openingId}/requests`, {
      text: 'Faixa acima do que o time paga hoje',
    })
    expect(asked.status).toBe(202)
    const draft = await h.call(people.peopleTeam, 'GET', `/openings/${openingId}/draft`)
    expect(draft.body.opening.draft.pay.min).toBe(1800)
    expect(
      (await h.call(people.manager, 'POST', `/decisions/${approval?.id}`, { optionId: 'approve' })).status,
    ).toBe(403)
    await h.call(people.peopleTeam, 'POST', `/decisions/${approval?.id}`, { optionId: 'approve' })
    const opened = await detail(people.peopleTeam)
    expect(opened).toMatchObject({
      status: 'open',
      publicSlug: 'sdr-junior',
      pay: { min: 1800, max: 2400 },
      manager: { id: people.manager, name: 'Otavio' },
    })
    slug = opened.publicSlug as string
    const listed = (await h.call(people.manager, 'GET', '/openings?status=open')).body.openings
    expect(listed.find((row: { id: string }) => row.id === openingId)).toMatchObject({
      manager: { id: people.manager, name: 'Otavio' },
      peoplePartner: { id: people.peopleTeam, name: 'Thaliny' },
    })
    expect(opened.stages.map((s) => [s.id, s.actor])).toEqual([
      ['screening', { type: 'agent', action: 'screen' }],
      ['assessment', { type: 'agent', action: 'grade' }],
      ['conversation', { type: 'agent', action: 'message' }],
      ['people_interview', { type: 'person', person: { id: people.peopleTeam, name: 'Thaliny' } }],
      ['leader_interview', { type: 'person', person: { id: people.manager, name: 'Otavio' } }],
      ['offer', { type: 'person', person: { id: people.peopleTeam, name: 'Thaliny' } }],
    ])
    const setup = openingSetupSchema.parse(
      (await h.call(people.manager, 'GET', `/openings/${openingId}/setup`)).body,
    )
    expect(setup.profile.workplace).toEqual({
      mode: 'hybrid',
      city: 'Rio de Janeiro',
      days: '3 dias no escritório',
    })
    expect(setup.approvals.map((a) => a.kind)).toEqual(['other', 'reject_with_feedback', 'offer'])
  })

  it('shows what the agent did, and the people team undoes a rejection from the feed', async () => {
    for (const [key, body] of Object.entries({
      camila: candidate('Camila Souza', 'camila@example.com'),
      rui: candidate('Rui Lima', 'rui@example.com', { resumeText: 'Vendedor, mora em Manaus.' }),
    })) {
      await h.apply(slug, body)
      ids[key] = await h.applicationIdOf(body.email)
    }
    await h.recruiting.screening.screenPending()
    const page = await detail(people.peopleTeam)
    expect(page.exits).toEqual({ total: 1, withFeedback: 0, feedbackWaiting: 1 })
    expect(page.decisions.map((d) => d.title)).toEqual(['1 devolutiva de reprovação espera seu ok'])
    const filtered = page.activity.find((a) => a.kind === 'filter')
    expect(filtered).toMatchObject({
      undoable: true,
      summary: expect.stringContaining('Rui: Triagem'),
      applicationId: ids.rui,
    })
    expect(page.stages.find((s) => s.id === 'screening')?.count).toBe(0)
    expect((await detail(people.manager)).activity.find((a) => a.id === filtered?.id)?.undoable).toBe(false)
    const candidatePage = async (viewer: string) =>
      applicationSchema.parse((await h.call(viewer, 'GET', `/applications/${ids.rui}`)).body)
    const closed = await candidatePage(people.peopleTeam)
    expect(closed.closure).toEqual({
      status: 'rejected',
      stage: 'Triagem',
      at: expect.any(String),
      cause: 'profile',
      score: 8.5,
      minScore: expect.any(Number),
      reason: expect.any(String),
      byAgent: true,
      feedback: 'pending',
      feedbackAt: null,
      undoId: filtered?.id,
      aiWritesOnReopen: true,
    })
    expect(closed.steps.slice(0, 3).map((s) => [s.stageId, s.status, s.result])).toEqual([
      ['screening', 'failed', 'fora do perfil'],
      ['assessment', 'done', '8,5'],
      ['conversation', 'pending', null],
    ])
    expect((await candidatePage(people.manager)).closure).toMatchObject({
      byAgent: true,
      undoId: null,
      aiWritesOnReopen: false,
    })
    expect((await h.call(people.manager, 'POST', `/activities/${filtered?.id}/undo`)).status).toBe(403)
    const undone = await h.call(people.peopleTeam, 'POST', `/activities/${filtered?.id}/undo`)
    expect(undone.body.application).toMatchObject({ status: 'active', stage: 'conversation' })
    expect((await candidatePage(people.peopleTeam)).closure).toBeNull()
    expect((await h.call(people.peopleTeam, 'POST', `/activities/${filtered?.id}/undo`)).status).toBe(409)
    expect((await detail(people.peopleTeam)).exits.total).toBe(0)
  })

  it('opens the candidate page with the steps, the brief and what the viewer can do', async () => {
    const id = ids.camila as string
    const page = applicationSchema.parse((await h.call(people.manager, 'GET', `/applications/${id}`)).body)
    expect(page.steps.map((s) => [s.stageId, s.status, s.result])).toEqual([
      ['screening', 'done', 'página de vagas'],
      ['assessment', 'done', '8,5'],
      ['conversation', 'current', null],
      ['people_interview', 'pending', null],
      ['leader_interview', 'pending', null],
      ['offer', 'pending', null],
    ])
    expect(page.brief?.facts).toContainEqual({ label: 'Nota na prova', value: '8,5' })
    expect(page.evidence.messages[0]).toMatchObject({ from: 'agent', onBehalfOf: 'Thaliny' })
    expect(page.allowedActions).toEqual([])
    expect(
      applicationSchema.parse((await h.call(people.peopleTeam, 'GET', `/applications/${id}`)).body)
        .allowedActions,
    ).toEqual(['reject_with_feedback'])
  })

  it('lets the leader approve for the offer at the leader stage', async () => {
    const id = ids.camila as string
    expect((await h.call(people.peopleTeam, 'POST', `/applications/${id}/approve-for-offer`)).status).toBe(
      409,
    )
    await h.call(people.peopleTeam, 'POST', `/applications/${id}/move`, { stage: 'leader_interview' })
    const page = applicationSchema.parse((await h.call(people.manager, 'GET', `/applications/${id}`)).body)
    expect(page.allowedActions).toEqual(['approve_for_offer', 'reject_with_feedback'])
    expect((await h.call(people.peer, 'POST', `/applications/${id}/approve-for-offer`)).status).toBe(404)
    const approved = await h.call(people.manager, 'POST', `/applications/${id}/approve-for-offer`)
    expect(approved.body.application).toMatchObject({ stage: 'offer', status: 'active' })
    const opening = await detail(people.manager)
    expect(opening.goal).toMatchObject({
      target: 3,
      reached: 1,
      stageName: 'Conversa com líder',
      candidates: [{ applicationId: id, name: 'Camila Souza' }],
    })
  })

  it('rejects with feedback the way the screen asks, and the decision only leads to the review', async () => {
    const id = ids.rui as string
    const rejected = await h.call(people.peopleTeam, 'POST', `/applications/${id}/reject`, { feedback: true })
    expect(rejected.body.application.status).toBe('rejected')
    const [batch] = (await detail(people.peopleTeam)).decisions
    expect(batch?.title).toBe('1 devolutiva de reprovação espera seu ok')
    expect(batch?.preview).toMatchObject({
      to: 'Rui Lima',
      body: expect.any(String),
      more: 0,
      channel: 'email',
    })
    const before = h.messenger.sent.length
    expect(
      (await h.call(people.peopleTeam, 'POST', `/decisions/${batch?.id}`, { optionId: 'review' })).status,
    ).toBe(400)
    expect(h.messenger.sent.length).toBe(before)
    await h.call(people.peopleTeam, 'POST', `/applications/${id}/feedback/approve`, {
      text: batch?.preview?.body,
    })
    await h.pool.query('UPDATE recruiting_applications SET feedback_due_at = $1 WHERE id = $2', [NOW, id])
    await h.recruiting.funnel.sendDueFeedback()
    expect(h.messenger.sent.length).toBe(before + 1)
    expect(h.messenger.sent.at(-1)?.body).toBe(batch?.preview?.body)
    expect((await detail(people.peopleTeam)).exits).toEqual({ total: 1, withFeedback: 1, feedbackWaiting: 0 })
    const closed = applicationSchema.parse(
      (await h.call(people.peopleTeam, 'GET', `/applications/${id}`)).body,
    )
    expect(closed.closure).toMatchObject({
      byAgent: false,
      cause: 'stated',
      feedback: 'sent',
      feedbackAt: expect.any(String),
      undoId: null,
    })
  })

  it('takes a request on a running opening as an instruction for the agent', async () => {
    await h.call(people.manager, 'POST', `/openings/${openingId}/requests`, {
      text: 'Experiência com escolas pesa a favor',
    })
    await h.recruiting.requests.idle()
    await h.apply(slug, candidate('Caio Nunes', 'caio@example.com'))
    await h.recruiting.screening.screenPending()
    const last = h.gateway.calls.filter((c) => c.feature === 'recruiting.screening').at(-1)?.prompt ?? ''
    expect(last).toContain('Experiência com escolas pesa a favor')
    const list = openingsListSchema.parse(
      (await h.call(people.peopleTeam, 'GET', '/openings?status=open')).body,
    )
    expect(list.counts).toEqual({ open: 1, draft: 0, closed: 0 })
    expect(list.metrics.applicationsThisMonth).toBe(3)
  })
})
