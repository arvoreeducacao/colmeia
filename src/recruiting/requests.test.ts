import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { openingDetailSchema } from '../../web/src/features/recruiting/api/schemas.js'
import { AgentActionLog } from '../agents/actions.js'
import type { FakeGateway } from '../agents/fake-gateway.js'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { FlowStore, type Lesson } from '../flows/store.js'
import { exampleRequestTurn } from './fixtures.js'
import { legacyRequestsOf, localTime, threadsOf } from './requests.js'
import { candidate, createHarness, type Harness, NOW } from './test-harness.js'

const lesson = (overrides: Partial<Lesson>): Lesson => ({
  id: 'l1',
  flow: 'recruiting',
  step: 'screening',
  scopeRef: 'opening:o1',
  kind: 'instruction',
  lesson: 'Prefira quem mora perto',
  authorId: 'p1',
  createdAt: '2026-12-16T12:00:00.000Z',
  ...overrides,
})

describe('opening request threads', () => {
  it('pairs the screening and conversation lessons the old box saved for one request', () => {
    const found = legacyRequestsOf(
      [
        lesson({ id: 'a' }),
        lesson({ id: 'b', step: 'conversation', createdAt: '2026-12-16T12:00:00.020Z' }),
        lesson({ id: 'c', lesson: 'Só triagem' }),
        lesson({ id: 'd', step: 'conversation', lesson: 'Outro texto' }),
        lesson({ id: 'e', kind: 'correction' }),
        lesson({ id: 'f', authorId: null }),
      ],
      new Set(),
      Date.parse('2026-12-16T13:00:00Z'),
    )
    expect(found).toEqual([
      {
        text: 'Prefira quem mora perto',
        authorId: 'p1',
        at: '2026-12-16T12:00:00.000Z',
        lessonIds: ['a', 'b'],
      },
    ])
    expect(
      legacyRequestsOf(
        [lesson({ id: 'a' }), lesson({ id: 'b', step: 'conversation' })],
        new Set(['a']),
        Date.now(),
      ),
    ).toEqual([])
    expect(
      legacyRequestsOf(
        [lesson({ id: 'a' }), lesson({ id: 'b', step: 'conversation' })],
        new Set(),
        Date.parse('2026-12-16T11:00:00Z'),
      ),
    ).toEqual([])
  })

  it('reads working, answered and failed from the log, and a retry works again', () => {
    const action = (
      id: string,
      kind: string,
      input: unknown,
      output: unknown = null,
      error: string | null = null,
    ) => ({
      id,
      agent: 'recruiting',
      action: kind,
      subjectRef: 'opening:o1',
      input,
      output,
      error,
      occurredAt: `2026-12-16T12:00:0${id.length}.000Z`,
    })
    const request = action('r', 'opening_request', { text: 'Oi?', authorId: 'p1' })
    expect(threadsOf([request]).map((t) => t.status)).toEqual(['working'])
    const failed = action('rf', 'opening_answer', { requestId: 'r' }, null, 'gateway down')
    expect(threadsOf([request, failed]).map((t) => t.status)).toEqual(['failed'])
    const retried = threadsOf([request, failed, action('rfr', 'opening_request_retry', { requestId: 'r' })])
    expect(retried.map((t) => [t.status, t.startedAt])).toEqual([['working', '2026-12-16T12:00:03.000Z']])
    const answered = threadsOf([
      request,
      action(
        'ra',
        'opening_answer',
        { requestId: 'r' },
        { kind: 'question', answer: 'Nada agora.', lessonIds: [] },
      ),
    ])
    expect(answered[0]).toMatchObject({ status: 'answered', answer: 'Nada agora.' })
  })

  it('writes the local time the person reads', () => {
    expect(localTime('2026-12-16T13:05:00.000Z', -180)).toBe('2026-12-16 10:05')
  })
})

function holdTurns(gateway: FakeGateway): () => void {
  const generate = gateway.generate.bind(gateway)
  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  gateway.generate = async (call) => {
    if (call.feature === 'recruiting.opening_request') await held
    return generate(call)
  }
  return () => {
    gateway.generate = generate
    release()
  }
}

describe.skipIf(!testDatabaseUrl)('a request in the opening box', () => {
  let h: Harness
  let flows: FlowStore
  let openingId: string

  const detail = async () =>
    openingDetailSchema.parse((await h.call(people.manager, 'GET', `/openings/${openingId}`)).body)
  const lessonsOf = async (step: string) =>
    (
      await h.pool.query<{ lesson: string }>(
        'SELECT lesson FROM flow_lessons WHERE scope_ref = $1 AND step = $2 ORDER BY created_at',
        [`opening:${openingId}`, step],
      )
    ).rows.map((row) => row.lesson)
  const ask = (text: string) => h.call(people.manager, 'POST', `/openings/${openingId}/requests`, { text })
  const lastPrompt = () => h.gateway.calls.filter((c) => c.feature === 'recruiting.opening_request').at(-1)

  beforeAll(async () => {
    h = await createHarness()
    flows = new FlowStore(h.pool)
    const opened = await h.openOpening()
    openingId = opened.id
    await h.apply(opened.slug, candidate('Camila Souza', 'camila@example.com'))
    await h.recruiting.screening.screenPending()
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('shows the question at once as the person line, then the AI answer from the opening facts', async () => {
    h.gateway.answer('recruiting.opening_request', {
      kind: 'question',
      answer: 'Uma candidatura chegou e já passou pela triagem.',
      lessons: [],
    })
    const release = holdTurns(h.gateway)
    const asked = await ask('q se ta fazendo?')
    expect(asked.status).toBe(202)
    expect(asked.body.request).toMatchObject({
      text: 'q se ta fazendo?',
      status: 'working',
      author: { id: people.manager, name: 'Otavio' },
      answer: null,
    })
    expect((await detail()).requests.map((r) => [r.text, r.status])).toEqual([
      ['q se ta fazendo?', 'working'],
    ])
    release()
    await h.recruiting.requests.idle()
    const [request] = (await detail()).requests
    expect(request).toMatchObject({
      status: 'answered',
      answer: 'Uma candidatura chegou e já passou pela triagem.',
    })
    const call = lastPrompt()
    expect(call?.effort).toBe('low')
    expect(call?.system).toContain('out_of_reach')
    expect(call?.prompt).toContain('Opening: SDR Júnior')
    expect(call?.prompt).toContain('Hiring manager: Otavio. People partner: Thaliny.')
    expect(call?.prompt).toContain('Applications so far: 1.')
    expect(call?.prompt).toMatch(/Triagem \| AI \| .* \| \d \| \d \| 0/)
    expect(call?.prompt).toContain('Passou na triagem e tirou 8,5 na prova de IA')
    expect(call?.prompt).not.toContain('Camila')
    expect(call?.prompt).toContain('"""q se ta fazendo?"""')
    expect(await lessonsOf('screening')).toEqual([])
    expect(await lessonsOf('conversation')).toEqual([])
  })

  it('keeps an instruction only for the step it changes and says what changed', async () => {
    h.gateway.answer('recruiting.opening_request', {
      kind: 'instruction',
      answer: 'A partir da próxima mensagem no WhatsApp, a IA pergunta o bairro de quem se candidatou.',
      lessons: [{ step: 'conversation', lesson: 'Pergunte o bairro de quem se candidatou.' }],
    })
    await ask('Pergunta o bairro no zap')
    await h.recruiting.requests.idle()
    expect(await lessonsOf('conversation')).toEqual(['Pergunte o bairro de quem se candidatou.'])
    expect(await lessonsOf('screening')).toEqual([])
    const [latest, earlier] = (await detail()).requests
    expect(latest).toMatchObject({
      text: 'Pergunta o bairro no zap',
      answer: 'A partir da próxima mensagem no WhatsApp, a IA pergunta o bairro de quem se candidatou.',
    })
    expect(earlier?.text).toBe('q se ta fazendo?')
    expect(lastPrompt()?.prompt).toContain('person: q se ta fazendo? | you: Uma candidatura chegou')
  })

  it('says plainly what it cannot do and keeps no lesson', async () => {
    h.gateway.answer('recruiting.opening_request', {
      kind: 'out_of_reach',
      answer: 'Não consigo mudar a faixa de uma vaga aberta. Quem muda é o time de Gente, com a Thaliny.',
      lessons: [{ step: 'screening', lesson: 'Faixa de 3.000' }],
    })
    await ask('Sobe a faixa para 3 mil')
    await h.recruiting.requests.idle()
    expect((await detail()).requests[0]).toMatchObject({
      status: 'answered',
      answer: 'Não consigo mudar a faixa de uma vaga aberta. Quem muda é o time de Gente, com a Thaliny.',
    })
    expect(await lessonsOf('screening')).toEqual([])
  })

  it('shows a failed turn without losing the request, and a retry answers it', async () => {
    h.gateway.answer('recruiting.opening_request', () => {
      throw new Error('gateway down')
    })
    await ask('Quantas pessoas estão no WhatsApp?')
    await h.recruiting.requests.idle()
    const [failed] = (await detail()).requests
    expect(failed).toMatchObject({
      text: 'Quantas pessoas estão no WhatsApp?',
      status: 'failed',
      answer: null,
    })
    expect(
      (await h.call(people.peer, 'POST', `/openings/${openingId}/requests/${failed?.id}/retry`)).status,
    ).toBe(404)
    h.gateway.answer('recruiting.opening_request', {
      kind: 'question',
      answer: 'Ninguém agora.',
      lessons: [],
    })
    const retried = await h.call(
      people.manager,
      'POST',
      `/openings/${openingId}/requests/${failed?.id}/retry`,
    )
    expect(retried.status).toBe(202)
    expect(retried.body.request.status).toBe('working')
    await h.recruiting.requests.idle()
    expect((await detail()).requests[0]).toMatchObject({
      id: failed?.id,
      status: 'answered',
      answer: 'Ninguém agora.',
    })
    expect(
      (await h.call(people.manager, 'POST', `/openings/${openingId}/requests/${failed?.id}/retry`)).status,
    ).toBe(409)
  })

  it('answers once the requests the old box saved as lessons, and leaves only the lessons the answer keeps', async () => {
    h.gateway.answer('recruiting.opening_request', exampleRequestTurn)
    const old = new Date(NOW.getTime() - 60 * 60_000).toISOString()
    for (const step of ['screening', 'conversation']) {
      await h.pool.query(
        `INSERT INTO flow_lessons (id, flow, step, scope_ref, kind, lesson, author_id, created_at)
         VALUES (gen_random_uuid(), 'recruiting', $1, $2, 'instruction', 'Prefira quem mora no Rio', $3, $4)`,
        [step, `opening:${openingId}`, people.manager, old],
      )
    }
    const calls = h.gateway.calls.length
    expect(await h.recruiting.requests.sweep()).toBe(1)
    expect(await h.recruiting.requests.sweep()).toBe(0)
    expect(h.gateway.calls.length).toBe(calls + 1)
    const legacy = (await detail()).requests.find((r) => r.text === 'Prefira quem mora no Rio')
    expect(legacy).toMatchObject({ at: old, status: 'answered', author: { name: 'Otavio' } })
    expect(await lessonsOf('screening')).toEqual(['Prefira quem mora no Rio'])
    expect(await lessonsOf('conversation')).toEqual(['Pergunte o bairro de quem se candidatou.'])
    expect(lastPrompt()?.prompt).not.toContain('- Prefira quem mora no Rio')
  })

  it('answers a request whose turn never finished', async () => {
    h.gateway.answer('recruiting.opening_request', { kind: 'question', answer: 'Tudo parado.', lessons: [] })
    await new AgentActionLog(h.pool).record({
      agent: 'recruiting',
      action: 'opening_request',
      subjectRef: `opening:${openingId}`,
      input: { text: 'E aí?', authorId: people.manager },
      output: undefined,
      error: null,
      occurredAt: new Date(NOW.getTime() - 10 * 60_000).toISOString(),
    })
    expect(await h.recruiting.requests.sweep()).toBe(1)
    expect((await detail()).requests.find((r) => r.text === 'E aí?')).toMatchObject({
      status: 'answered',
      answer: 'Tudo parado.',
    })
    expect(
      await flows.listLessonsOfScopes({ flow: 'recruiting', scopeRefs: [`opening:${openingId}`] }),
    ).toHaveLength(2)
  })

  it('keeps asking only for who acts on the opening', async () => {
    expect(
      (await h.call(people.peer, 'POST', `/openings/${openingId}/requests`, { text: 'Oi, tudo bem?' }))
        .status,
    ).toBe(404)
  })
})

describe.skipIf(!testDatabaseUrl)('a request on a draft waiting for approval', () => {
  let h: Harness

  beforeAll(async () => {
    h = await createHarness()
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('still sends the draft back with the request, without an AI turn in the feed', async () => {
    const requested = await h.call(people.manager, 'POST', '/requests', { text: 'Preciso de um SDR júnior.' })
    const id = requested.body.opening.id as string
    await h.call(people.manager, 'POST', `/openings/${id}/answers`, {
      answers: [{ questionId: 'onsite', answer: '3' }],
    })
    const asked = await h.call(people.peopleTeam, 'POST', `/openings/${id}/requests`, {
      text: 'Faixa acima do que o time paga hoje',
    })
    expect(asked).toEqual({ status: 202, body: { received: true } })
    const redraft = h.gateway.calls.filter((c) => c.feature === 'recruiting.opening_draft').at(-1)
    expect(redraft?.prompt).toContain('"""Faixa acima do que o time paga hoje"""')
    expect(h.gateway.calls.some((c) => c.feature === 'recruiting.opening_request')).toBe(false)
    const draft = await h.call(people.peopleTeam, 'GET', `/openings/${id}/draft`)
    expect(draft.body.opening.status).toBe('awaiting_approval')
    expect((await h.call(people.peopleTeam, 'GET', `/openings/${id}`)).body.requests).toEqual([])
  })
})
