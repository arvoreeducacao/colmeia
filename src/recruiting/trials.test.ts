import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { applicationSchema, openingSetupSchema } from '../../web/src/features/recruiting/api/schemas.js'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { createHttpTrials, loadTrialsConfig, TrialProviderError } from './channels/trials.js'
import { createFakeTrials, TrialUnavailableError } from './ports.js'
import { candidate, createHarness, type Harness } from './test-harness.js'

const key = 'k'.repeat(32)

describe('trial providers over HTTP', () => {
  it('reads the address and key of each trial, both or neither', () => {
    expect(loadTrialsConfig({})).toEqual({})
    expect(
      loadTrialsConfig({
        RECRUITING_SALES_CALL_URL: 'https://crm.example.com/trials',
        RECRUITING_SALES_CALL_KEY: key,
      }),
    ).toEqual({ sales_call: { url: 'https://crm.example.com/trials', key } })
    expect(() => loadTrialsConfig({ RECRUITING_CODING_URL: 'https://code.example.com' })).toThrow()
    expect(() =>
      loadTrialsConfig({ RECRUITING_CODING_URL: 'https://code.example.com', RECRUITING_CODING_KEY: 'short' }),
    ).toThrow()
  })

  it('invites with the service key and maps the graded result', async () => {
    const requests: { url: string; method: string; auth: string | null; body: unknown }[] = []
    const fetcher = (async (url: string, init: RequestInit) => {
      requests.push({
        url,
        method: init.method ?? 'GET',
        auth: new Headers(init.headers).get('authorization'),
        body: init.body ? JSON.parse(String(init.body)) : null,
      })
      if (init.method === 'POST') {
        return Response.json({
          id: 'cand 1',
          link: 'https://crm.example.com/i/abc',
          expiresAt: '2026-12-23T13:00:00Z',
        })
      }
      return Response.json({
        status: 'done',
        score: 8.46,
        summary: 'Contornou a objeção de preço.',
        durationSeconds: 412,
        criteria: [{ label: 'Abertura', score: 9 }],
        checks: [{ text: 'Marcou a reunião', passed: true }],
      })
    }) as unknown as typeof fetch
    const trials = createHttpTrials({ sales_call: { url: 'https://crm.example.com/trials/', key } }, fetcher)
    const invite = await trials.invite({
      kind: 'sales_call',
      reference: 'app:sales_call',
      name: 'Camila Souza',
      email: 'camila@example.com',
      phone: null,
      openingTitle: 'SDR',
    })
    expect(invite).toEqual({
      externalId: 'cand 1',
      link: 'https://crm.example.com/i/abc',
      expiresAt: '2026-12-23T13:00:00.000Z',
    })
    expect(await trials.outcome('sales_call', 'cand 1')).toEqual({
      status: 'done',
      score: 8.5,
      result: {
        summary: 'Contornou a objeção de preço.',
        durationSeconds: 412,
        criteria: [{ label: 'Abertura', score: 9 }],
        checks: [{ text: 'Marcou a reunião', passed: true }],
      },
    })
    expect(requests.map((r) => [r.method, r.url, r.auth])).toEqual([
      ['POST', 'https://crm.example.com/trials/invites', `Bearer ${key}`],
      ['GET', 'https://crm.example.com/trials/invites/cand%201', `Bearer ${key}`],
    ])
    expect(requests[0]?.body).toEqual({
      reference: 'app:sales_call',
      name: 'Camila Souza',
      email: 'camila@example.com',
      phone: null,
      openingTitle: 'SDR',
    })
  })

  it('refuses a missing trial, an error answer and an insecure link', async () => {
    const trials = createHttpTrials({ coding: { url: 'https://code.example.com', key } }, (async () =>
      Response.json({
        id: 'x',
        link: 'http://code.example.com/x',
        expiresAt: '2026-12-23T13:00:00Z',
      })) as unknown as typeof fetch)
    const input = { reference: 'r', name: 'A', email: null, phone: null, openingTitle: 'T' }
    await expect(trials.invite({ kind: 'sales_call', ...input })).rejects.toBeInstanceOf(
      TrialUnavailableError,
    )
    await expect(trials.invite({ kind: 'coding', ...input })).rejects.toThrow()
    const failing = createHttpTrials(
      { coding: { url: 'https://code.example.com', key } },
      (async () => new Response('no', { status: 401 })) as unknown as typeof fetch,
    )
    await expect(failing.outcome('coding', 'x')).rejects.toBeInstanceOf(TrialProviderError)
  })
})

describe.skipIf(!testDatabaseUrl)('trial stages of an opening', () => {
  let h: Harness
  let opening: { id: string; slug: string }
  const trials = createFakeTrials()
  const ids: Record<string, string> = {}

  const record = async (id: string) =>
    (await h.call(people.peopleTeam, 'GET', `/applications/${id}/record`)).body
  const trialRow = async (id: string, stage: string) =>
    (
      await h.pool.query<{ status: string; score: string | null; link_sent_at: Date | null }>(
        'SELECT status, score, link_sent_at FROM recruiting_trials WHERE application_id = $1 AND stage = $2',
        [id, stage],
      )
    ).rows[0]

  beforeAll(async () => {
    h = await createHarness({}, { trials })
    opening = await h.openOpening()
    for (const [name, body] of Object.entries({
      camila: candidate('Camila Souza', 'camila@example.com'),
      leo: candidate('Leo Reis', 'leo@example.com', { phone: null }),
      nina: candidate('Nina Lima', 'nina@example.com', { phone: '+55 21 98888-0000' }),
    })) {
      await h.apply(opening.slug, body)
      ids[name] = await h.applicationIdOf(body.email)
    }
    await h.recruiting.screening.screenPending()
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('lets the leader add the sales call and the coding interview as stages', async () => {
    expect(
      (await h.call(people.peer, 'POST', `/openings/${opening.id}/trials`, { kind: 'coding' })).status,
    ).toBe(404)
    const call = await h.call(people.manager, 'POST', `/openings/${opening.id}/trials`, {
      kind: 'sales_call',
    })
    expect(call.status).toBe(201)
    const coding = await h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/trials`, {
      kind: 'coding',
      after: 'sales_call',
      minScore: 6,
    })
    expect(coding.status).toBe(201)
    expect(
      (await h.call(people.manager, 'POST', `/openings/${opening.id}/trials`, { kind: 'coding' })).status,
    ).toBe(409)
    expect(
      (
        await h.call(people.manager, 'POST', `/openings/${opening.id}/trials`, {
          kind: 'coding',
          after: 'offer',
        })
      ).status,
    ).toBe(409)
    const setup = await h.call(people.peopleTeam, 'GET', `/openings/${opening.id}/setup`)
    const stages = openingSetupSchema.parse(setup.body).stages
    expect(stages.map((stage) => stage.id)).toEqual([
      'screening',
      'assessment',
      'conversation',
      'sales_call',
      'coding',
      'people_interview',
      'leader_interview',
      'offer',
    ])
    expect(stages.find((stage) => stage.id === 'sales_call')).toMatchObject({
      name: 'Ligação simulada',
      uses: [{ kind: 'call', label: 'Ligação com cliente simulado por IA' }],
      passRule: { current: 'nota 7 ou mais' },
    })
  })

  it('sends the sales call link when the conversation passes', async () => {
    const id = ids.camila as string
    const before = h.messenger.sent.length
    await h.call(people.peopleTeam, 'POST', `/applications/${id}/messages/inbound`, {
      channel: 'whatsapp',
      body: 'Topo a faixa e posso de terça a quinta.',
    })
    expect((await record(id)).application.stage).toBe('sales_call')
    expect(trials.invites.at(-1)).toEqual({
      kind: 'sales_call',
      reference: `${id}:sales_call`,
      name: 'Camila Souza',
      email: 'camila@example.com',
      phone: '+55 21 99999-0000',
      openingTitle: 'SDR Júnior',
    })
    const link = h.messenger.sent.slice(before).at(-1)
    expect(link?.body).toContain('Ligação simulada')
    expect(link?.body).toContain('https://trials.example.com/sales_call/')
    expect((await trialRow(id, 'sales_call'))?.link_sent_at).not.toBeNull()
  })

  it('answers questions during the trial without moving the candidate', async () => {
    const id = ids.camila as string
    await h.call(people.peopleTeam, 'POST', `/applications/${id}/messages/inbound`, {
      channel: 'whatsapp',
      body: 'Topo a faixa e posso de terça a quinta.',
    })
    expect((await record(id)).application.stage).toBe('sales_call')
    expect(trials.invites).toHaveLength(1)
  })

  it('moves on with a passing score and stops at a low one, with feedback waiting', async () => {
    const id = ids.camila as string
    expect(await h.recruiting.conversation.trials.poll()).toBe(0)
    trials.outcomes.set(`sales_call-${id}:sales_call`, {
      status: 'done',
      score: 8.5,
      result: {
        summary: 'Contornou a objeção de preço.',
        durationSeconds: 412,
        criteria: [{ label: 'Abertura', score: 9 }],
        checks: [{ text: 'Marcou a reunião', passed: true }],
      },
    })
    expect(await h.recruiting.conversation.trials.poll()).toBe(1)
    expect((await record(id)).application.stage).toBe('coding')
    expect(trials.invites.at(-1)).toMatchObject({ kind: 'coding', reference: `${id}:coding` })

    trials.outcomes.set(`coding-${id}:coding`, {
      status: 'done',
      score: 4,
      result: { summary: 'Não testou o caso vazio.', durationSeconds: null, criteria: [], checks: [] },
    })
    expect(await h.recruiting.conversation.trials.poll()).toBe(1)
    const { application, events } = await record(id)
    expect(application).toMatchObject({
      status: 'rejected',
      rejectedStage: 'coding',
      rejectionReason: 'Nota 4 na Entrevista de código, abaixo de 6',
      feedbackStatus: 'pending',
    })
    expect(events.map((event: { summary: string }) => event.summary)).toEqual(
      expect.arrayContaining(['Nota 8,5 na Ligação simulada', 'Nota 4 na Entrevista de código']),
    )
  })

  it('shows both results on the application page', async () => {
    const page = applicationSchema.parse(
      (await h.call(people.manager, 'GET', `/applications/${ids.camila}`)).body,
    )
    expect(page.steps.filter((step) => ['sales_call', 'coding'].includes(step.stageId))).toEqual([
      expect.objectContaining({ stageId: 'sales_call', status: 'done', result: '8,5' }),
      expect.objectContaining({ stageId: 'coding', status: 'failed', result: '4' }),
    ])
    expect(page.evidence.calls).toEqual([
      expect.objectContaining({
        scenario: 'Ligação simulada',
        score: 8.5,
        durationSeconds: 412,
        criteria: [{ label: 'Abertura', score: 9 }],
        checks: [{ text: 'Marcou a reunião', passed: true }],
      }),
    ])
    expect(page.brief?.facts).toEqual(
      expect.arrayContaining([
        { label: 'Nota na Ligação simulada', value: '8,5' },
        { label: 'Nota na Entrevista de código', value: '4' },
      ]),
    )
  })

  it('sends the link by e-mail when a person moves the candidate, and records a failed trial', async () => {
    const id = ids.leo as string
    const before = h.messenger.sent.length
    expect(
      (await h.call(people.peopleTeam, 'POST', `/applications/${id}/move`, { stage: 'sales_call' })).status,
    ).toBe(200)
    expect(h.messenger.sent.slice(before).map((m) => [m.channel, m.to])).toEqual([
      ['email', 'leo@example.com'],
    ])
    trials.outcomes.set(`sales_call-${id}:sales_call`, { status: 'failed', reason: 'a ligação caiu' })
    await h.recruiting.conversation.trials.poll()
    expect(await trialRow(id, 'sales_call')).toMatchObject({ status: 'failed' })
    const { application, events } = await record(id)
    expect(application).toMatchObject({ status: 'active', stage: 'sales_call' })
    expect(events.at(-1)?.summary).toBe('A Ligação simulada falhou: a ligação caiu')
  })

  it('holds the link until the candidate answers when WhatsApp only takes the template', async () => {
    const id = ids.nina as string
    await h.pool.query('DELETE FROM recruiting_messages WHERE application_id = $1', [id])
    const before = h.messenger.sent.length
    await h.call(people.peopleTeam, 'POST', `/applications/${id}/move`, { stage: 'sales_call' })
    const sent = h.messenger.sent.slice(before)
    expect(sent).toHaveLength(1)
    expect(sent[0]?.template?.name).toBe('recruiting_first_contact')
    expect((await trialRow(id, 'sales_call'))?.link_sent_at).toBeNull()

    await h.call(people.peopleTeam, 'POST', `/applications/${id}/messages/inbound`, {
      channel: 'whatsapp',
      body: 'Oi, pode mandar!',
    })
    expect(h.messenger.sent.at(-1)?.body).toContain('https://trials.example.com/sales_call/')
    expect((await trialRow(id, 'sales_call'))?.link_sent_at).not.toBeNull()
  })

  it('keeps a trial stage while candidates are in it', async () => {
    expect((await h.call(people.manager, 'DELETE', `/openings/${opening.id}/trials/sales_call`)).status).toBe(
      409,
    )
    expect((await h.call(people.manager, 'DELETE', `/openings/${opening.id}/trials/coding`)).status).toBe(200)
  })
})

describe.skipIf(!testDatabaseUrl)('a trial stage without its provider', () => {
  let h: Harness

  beforeAll(async () => {
    h = await createHarness()
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('records that the trial is off and leaves the candidate for a person', async () => {
    const opening = await h.openOpening()
    await h.call(people.manager, 'POST', `/openings/${opening.id}/trials`, { kind: 'sales_call' })
    await h.apply(opening.slug, candidate('Rui Melo', 'rui@example.com'))
    const id = await h.applicationIdOf('rui@example.com')
    await h.recruiting.screening.screenPending()
    expect(
      (await h.call(people.peopleTeam, 'POST', `/applications/${id}/move`, { stage: 'sales_call' })).status,
    ).toBe(200)
    const { events } = (await h.call(people.peopleTeam, 'GET', `/applications/${id}/record`)).body
    expect(events.at(-1)).toMatchObject({
      type: 'trial_failed',
      summary: 'Ligação simulada não está ligada no Enxame: mova a pessoa candidata à mão.',
    })
  })
})
