import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../../core/fixtures.js'
import { testDatabaseUrl } from '../../db/test-database.js'
import { candidate, createHarness, type Harness } from '../test-harness.js'
import type { Coaching, Scenario } from './call-prompts.js'
import { type BoundedTurn, boundedTurn, outcomeOf, PERSONA_FALLBACK, stepsOf } from './calls.js'
import type { TrialCall } from './store.js'
import {
  callIdOf,
  conversationVerdict,
  loadVoiceConfig,
  type ProviderConversation,
  sameKey,
  type VoiceClient,
} from './voice.js'

const llmKey = 'l'.repeat(32)

const scenarioInput = {
  title: 'Diretora sem tempo',
  kind: 'cold_call',
  difficulty: 'medium',
  personaName: 'Marta',
  personaRole: 'diretora',
  schoolName: 'Escola Horizonte',
  persona: {
    manner: 'Apressada e direta.',
    facts: ['A escola tem 400 alunos.'],
    objections: ['Agora não tenho tempo.'],
    acceptance: 'the caller offers a short meeting with a date',
  },
  briefing: ['A escola usa livros impressos.'],
  objective: 'Marcar uma reunião com data',
  scorecard: ['Fez uma abertura clara?', 'Marcou o próximo passo?'],
}

const exerciseInput = {
  title: 'Contato errado',
  objective: 'When the school hands over another contact, the agent asks for the person who decides.',
  instructions: 'Mude só a parte de contatos do roteiro.',
  sectionTitle: 'Contatos',
  baseContent:
    '# Roteiro\n\n## Abertura\nApresente a plataforma.\n\n## Contatos\nSiga com quem respondeu.\n\n## Fechamento\nMarque a reunião.',
  cases: [
    {
      id: 'a',
      kind: 'target',
      label: 'indicou a coordenadora',
      summary: 'A secretária passou o contato da coordenadora.',
      wrong: 'Seguiu com a secretária.',
      history: [{ speaker: 'lead', text: 'Quem cuida disso é a coordenadora Ana.' }],
      reference: 'Ótimo, posso te contar mais sobre a plataforma?',
    },
    {
      id: 'b',
      kind: 'control',
      label: 'pediu horário',
      summary: 'A diretora pediu um horário.',
      wrong: null,
      history: [{ speaker: 'lead', text: 'Pode ser terça às 10h?' }],
      reference: 'Combinado, terça às 10h.',
    },
  ],
}

const coaching: Coaching = {
  strengths: ['Abriu dizendo quem era [00:05]'],
  improvements: ['Poderia ter perguntado mais [01:10]'],
  missed: [],
  score: 8,
  scorecard: [
    { question: 'Fez uma abertura clara?', score: 9, justification: 'Disse o nome e o motivo [00:05]' },
    { question: 'Marcou o próximo passo?', score: 7, justification: 'Marcou terça [03:40]' },
  ],
  objective: { outcome: 'met', headline: 'Reunião marcada', explanation: 'A diretora aceitou terça às 10h.' },
}

const transcriptOf = (lines: number) =>
  Array.from({ length: lines }, (_, index) => ({
    role: index % 2 === 0 ? 'agent' : 'user',
    message:
      index % 2 === 0
        ? 'Escola Horizonte, Marta falando, pois não?'
        : 'Oi Marta, aqui é da Árvore, tudo bem?',
    time_in_call_secs: index * 10,
  }))

function createFakeVoice() {
  const conversations = new Map<string, ProviderConversation>()
  const created: Record<string, unknown>[] = []
  const deleted: string[] = []
  const client: VoiceClient = {
    async ensureSecret() {
      return 'secret-1'
    },
    async createAgent(body) {
      created.push(body)
      return 'agent-1'
    },
    async updateAgent() {},
    async agentExists(agentId) {
      return agentId === 'agent-1'
    },
    async signedUrl(agentId) {
      return `wss://voice.example.com/session?agent=${agentId}`
    },
    async conversation(id) {
      return conversations.get(id) ?? null
    },
    async audio(id) {
      return conversations.has(id)
        ? new Response('audio-bytes', { headers: { 'content-type': 'audio/mpeg' } })
        : null
    },
    async deleteConversation(id) {
      deleted.push(id)
      conversations.delete(id)
    },
  }
  return { client, conversations, created, deleted }
}

const finished = (callId: string, lines: number, agentId = 'agent-1'): ProviderConversation => ({
  agent_id: agentId,
  status: 'done',
  transcript: transcriptOf(lines),
  metadata: { call_duration_secs: 240 },
  conversation_initiation_client_data: { custom_llm_extra_body: { trial_call_id: callId } },
})

describe('sales call rules', () => {
  const scenario = { ...scenarioInput, id: 's1', status: 'active' } as unknown as Scenario
  const call = (overrides: Partial<TrialCall>): TrialCall => ({
    id: 'c',
    trialId: 't',
    step: 1,
    scenarioId: 's1',
    status: 'failed',
    conversationId: null,
    coaching: null,
    score: null,
    durationSeconds: null,
    error: null,
    startedAt: '2026-12-16T13:00:00Z',
    firstTurnAt: null,
    lastTurnAt: null,
    finishedAt: null,
    ...overrides,
  })

  it('gives a second try after a dropped call and gives up after two', () => {
    expect(stepsOf([scenario], [])[0]?.status).toBe('pending')
    expect(stepsOf([scenario], [call({})])[0]?.status).toBe('retry_available')
    expect(stepsOf([scenario], [call({}), call({ id: 'd' })])[0]?.status).toBe('failed')
    expect(outcomeOf(stepsOf([scenario], [call({}), call({ id: 'd' })]))).toEqual({
      status: 'failed',
      reason: 'nenhuma ligação chegou a uma conversa',
    })
  })

  it('gives new tries after a new link and keeps what was already done', () => {
    const calls = [call({}), call({ id: 'd' }), call({ id: 'e', step: 2, status: 'done', score: 7 })]
    const steps = stepsOf([scenario, { ...scenario, id: 's2' }], calls, '2026-12-17T13:00:00Z')
    expect(steps.map((step) => step.status)).toEqual(['pending', 'done'])
    expect(outcomeOf(steps)).toEqual({ status: 'pending' })
  })

  it('keeps the best graded call of a step and averages the steps', () => {
    const outcome = outcomeOf(
      stepsOf(
        [scenario, { ...scenario, id: 's2' }],
        [
          call({ status: 'done', score: 6, coaching, durationSeconds: 100 }),
          call({ id: 'b', status: 'done', score: 8, coaching, durationSeconds: 200 }),
          call({ id: 'e', step: 2 }),
          call({ id: 'f', step: 2 }),
        ],
      ),
    )
    expect(outcome).toMatchObject({ status: 'done', score: 4, result: { durationSeconds: 200 } })
  })

  it('reads the voice keys together and checks the persona key', () => {
    expect(loadVoiceConfig('https://people.example.com/', {})).toBeUndefined()
    expect(loadVoiceConfig('https://people.example.com', { ELEVENLABS_API_KEY: 'x' })).toBeUndefined()
    expect(
      loadVoiceConfig('https://people.example.com/', {
        ELEVENLABS_API_KEY: 'x',
        RECRUITING_VOICE_LLM_KEY: llmKey,
      }),
    ).toEqual({ apiKey: 'x', llmKey, baseUrl: 'https://people.example.com' })
    expect(sameKey(llmKey, `Bearer ${llmKey}`)).toBe(true)
    expect(sameKey(llmKey, 'Bearer nope')).toBe(false)
    expect(sameKey(llmKey, undefined)).toBe(false)
  })

  it('binds a provider conversation to its call', () => {
    const id = '0f0e8a52-2f43-4c8a-9e43-5b8f0d9e8a11'
    expect(callIdOf({ custom_llm_extra_body: { trial_call_id: id } })).toBe(id)
    expect(callIdOf({ trial_call_id: 'not-an-id' })).toBeNull()
    expect(conversationVerdict(finished(id, 30), { agentId: 'agent-1', callId: id })).toBe('ready')
    expect(conversationVerdict(finished(id, 30, 'other'), { agentId: 'agent-1', callId: id })).toBe(
      'mismatch',
    )
    expect(
      conversationVerdict({ ...finished(id, 30), status: 'processing' }, { agentId: 'agent-1', callId: id }),
    ).toBe('pending')
  })
})

describe('a persona turn with a deadline', () => {
  const limits = { firstTokenMs: 40, turnMs: 120, fallback: 'Pode repetir?' }
  const sleep = (ms: number, signal?: AbortSignal) =>
    new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, ms)
      signal?.addEventListener('abort', () => {
        clearTimeout(timer)
        reject(new Error('aborted'))
      })
    })
  const run = async (source: (signal: AbortSignal) => AsyncIterable<string>) => {
    const reports: BoundedTurn[] = []
    let text = ''
    for await (const part of boundedTurn(source, limits, (turn) => reports.push(turn))) text += part
    return { text, report: reports[0] }
  }

  it('passes the model text through', async () => {
    const result = await run(async function* () {
      yield 'Agora '
      yield 'não.'
    })
    expect(result.text).toBe('Agora não.')
    expect(result.report).toMatchObject({ outcome: 'ok', chars: 10 })
  })

  it('answers with the fallback when the model says nothing', async () => {
    const result = await run(async function* () {
      yield ''
    })
    expect(result).toMatchObject({ text: 'Pode repetir?', report: { outcome: 'empty', chars: 0 } })
  })

  it('answers with the fallback when the model fails', async () => {
    const result = await run(async function* () {
      yield* []
      throw new Error('gateway down')
    })
    expect(result).toMatchObject({
      text: 'Pode repetir?',
      report: { outcome: 'error', error: 'gateway down' },
    })
  })

  it('stops waiting for a slow first word and cancels the model call', async () => {
    let aborted = false
    const result = await run(async function* (signal) {
      signal.addEventListener('abort', () => {
        aborted = true
      })
      await sleep(1_000, signal)
      yield 'tarde demais'
    })
    expect(result).toMatchObject({ text: 'Pode repetir?', report: { outcome: 'timeout', chars: 0 } })
    expect(aborted).toBe(true)
  })

  it('keeps what was said when the model stalls mid-answer', async () => {
    const result = await run(async function* (signal) {
      yield 'Olha, '
      await sleep(1_000, signal)
      yield 'nunca chega'
    })
    expect(result).toMatchObject({ text: 'Olha, ', report: { outcome: 'timeout', chars: 6 } })
  })
})

describe.skipIf(!testDatabaseUrl)('the simulated sales call inside Colmeia', () => {
  let h: Harness
  const voice = createFakeVoice()
  let token = ''
  let applicationId = ''
  let trialId = ''

  const open = (path: string, method = 'GET', body?: unknown) =>
    h.app.request(`/public/recruiting/trials/${token}${path}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  const persona = (body: unknown, key = llmKey) =>
    h.app.request('/hooks/recruiting/voice/llm/chat/completions', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
    })
  const start = async () => (await open('/calls/1/start', 'POST')).json()

  beforeAll(async () => {
    h = await createHarness(
      {},
      {
        voice: {
          client: voice.client,
          config: { apiKey: 'x', llmKey, baseUrl: 'https://people.example.com' },
        },
      },
    )
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('lets only the people team manage the call scenarios', async () => {
    expect((await h.call(people.manager, 'POST', '/sales-call/scenarios', scenarioInput)).status).toBe(403)
    const added = await h.call(people.peopleTeam, 'POST', '/sales-call/scenarios', scenarioInput)
    expect(added.status).toBe(201)
    expect((await h.call(people.peopleTeam, 'GET', '/sales-call/scenarios')).body.scenarios).toHaveLength(1)
    expect(
      (
        await h.call(people.peopleTeam, 'POST', '/sales-call/exercises', {
          ...exerciseInput,
          sectionTitle: 'Outra',
        })
      ).status,
    ).toBe(400)
    expect((await h.call(people.peopleTeam, 'POST', '/sales-call/exercises', exerciseInput)).status).toBe(201)
  })

  it('sends the candidate a link to the call page in Colmeia', async () => {
    const opening = await h.openOpening()
    await h.call(people.manager, 'POST', `/openings/${opening.id}/trials`, { kind: 'sales_call' })
    await h.apply(opening.slug, candidate('Camila Souza', 'camila@example.com', { phone: null }))
    applicationId = await h.applicationIdOf('camila@example.com')
    await h.recruiting.screening.screenPending()
    await h.call(people.peopleTeam, 'POST', `/applications/${applicationId}/move`, { stage: 'sales_call' })
    const body = h.messenger.sent.at(-1)?.body ?? ''
    token = body.match(/\/public\/trial\/([\w-]+)/)?.[1] ?? ''
    expect(token.length).toBeGreaterThan(20)
    const { rows } = await h.pool.query<{ id: string; external_id: string }>(
      'SELECT id, external_id FROM recruiting_trials WHERE application_id = $1',
      [applicationId],
    )
    trialId = rows[0]?.id as string
    expect(rows[0]?.external_id).not.toContain(token)

    expect((await h.app.request('/public/recruiting/trials/wrong-token')).status).toBe(404)
    const overview = await (await open('')).json()
    expect(overview).toMatchObject({
      firstName: 'Camila',
      openingTitle: 'SDR Júnior',
      consented: false,
      finished: false,
      steps: [{ step: 1, title: 'Diretora sem tempo', status: 'pending', triesLeft: 2 }],
    })
    expect(JSON.stringify(overview)).not.toContain('Agora não tenho tempo')
  })

  it('asks for consent, opens the call and speaks as the customer', async () => {
    expect((await open('/calls/1/start', 'POST')).status).toBe(409)
    expect((await open('/consent', 'POST')).status).toBe(200)
    const started = await start()
    expect(started).toMatchObject({
      signedUrl: 'wss://voice.example.com/session?agent=agent-1',
      overrides: { agent: { firstMessage: 'Escola Horizonte, Marta.' } },
    })
    expect(voice.created).toHaveLength(1)
    expect((await open('/calls/1/start', 'POST')).status).toBe(409)
    expect(
      (
        await h.call(people.peopleTeam, 'POST', `/applications/${applicationId}/call-link`, {
          until: '2026-12-20',
        })
      ).status,
    ).toBe(409)

    const body = {
      stream: true,
      messages: [
        { role: 'system', content: 'ignored' },
        { role: 'assistant', content: 'Escola Horizonte, Marta.' },
        { role: 'user', content: 'Oi Marta, aqui é da Árvore.' },
      ],
      custom_llm_extra_body: started.customLlmExtraBody,
    }
    expect((await persona(body, 'w'.repeat(32))).status).toBe(403)
    h.gateway.speak('recruiting.persona', 'Agora não tenho tempo.')
    const reply = await persona(body)
    expect(reply.headers.get('content-type')).toContain('text/event-stream')
    const text = await reply.text()
    expect(text).toContain('"content":"Agora ')
    expect(text.trim().endsWith('data: [DONE]')).toBe(true)
    const streamed = h.gateway.streams.at(-1)
    expect(streamed?.system).toContain('Marta')
    expect(streamed?.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user'])

    h.gateway.speak('recruiting.persona', '')
    const silent = await (await persona(body)).text()
    expect(silent).toContain(JSON.stringify(PERSONA_FALLBACK).slice(1, -1))
    expect(silent.trim().endsWith('data: [DONE]')).toBe(true)
  })

  it('gives a second try when the call ends too short', async () => {
    const { rows } = await h.pool.query<{ id: string }>(
      'SELECT id FROM recruiting_trial_calls WHERE trial_id = $1',
      [trialId],
    )
    const callId = rows[0]?.id as string
    voice.conversations.set('conv-1', finished(callId, 2))
    expect((await open('/calls/1/finish', 'POST', { callId, conversationId: 'conv-1' })).status).toBe(200)
    expect(await h.recruiting.calls.poll()).toBe(1)
    const overview = await (await open('')).json()
    expect(overview.steps[0]).toMatchObject({ status: 'retry_available', triesLeft: 1 })
  })

  it('grades the second call, scores the trial and moves the candidate on', async () => {
    const started = await start()
    voice.conversations.set('conv-2', finished(started.callId, 30))
    expect(
      (await open('/calls/1/finish', 'POST', { callId: started.callId, conversationId: 'conv-1' })).status,
    ).toBe(400)
    await open('/calls/1/finish', 'POST', { callId: started.callId, conversationId: 'conv-2' })
    h.gateway.answer('recruiting.call_coaching', coaching)
    expect(await h.recruiting.calls.poll()).toBe(1)
    expect(await h.recruiting.conversation.trials.poll()).toBe(0)

    const overview = await (await open('')).json()
    expect(overview.exercise).toMatchObject({
      title: 'Contato errado',
      content: 'Siga com quem respondeu.',
      testsLeft: 5,
    })
    const submit = (content: string) => open('/exercise/tests', 'POST', { content })
    expect((await submit('Siga com quem respondeu.')).status).toBe(400)
    expect((await submit('Peça o contato de quem decide e siga com essa pessoa.')).status).toBe(202)
    expect((await submit('Outra tentativa.')).status).toBe(409)
    expect((await open('/exercise/tests/1/deliver', 'POST')).status).toBe(409)
    h.gateway.answer('recruiting.exercise_reply', (call: { system: string }) => ({
      reply: call.system.includes('Peça o contato de quem decide')
        ? 'Pode me passar o contato da Ana?'
        : 'Oi',
    }))
    expect((await (await open('')).json()).exercise.tests[0]).toMatchObject({
      status: 'queued',
      casesDone: 0,
    })
    h.gateway.answer('recruiting.exercise_judge', { passed: true, reason: 'Pediu quem decide.' })
    expect(await h.recruiting.calls.runTests()).toBe(1)
    const tested = (await (await open('')).json()).exercise
    expect(tested.tests[0]).toMatchObject({
      testNo: 1,
      status: 'done',
      score: 10,
      linesAdded: 1,
      linesRemoved: 1,
      casesDone: 2,
    })
    expect(tested.tests[0].result.cases.map((c: { outcome: string }) => c.outcome)).toEqual(['done', 'kept'])
    expect(tested.testsLeft).toBe(4)
    expect((await open('/exercise/tests/1/deliver', 'POST')).status).toBe(200)
    expect((await submit('Mais uma.')).status).toBe(409)
    expect(await h.recruiting.conversation.trials.poll()).toBe(1)
    const { rows } = await h.pool.query<{ status: string; score: string; transcript: string }>(
      `SELECT t.status, t.score, c.transcript FROM recruiting_trials t
       JOIN recruiting_trial_calls c ON c.trial_id = t.id AND c.status = 'done' WHERE t.id = $1`,
      [trialId],
    )
    expect(rows[0]).toMatchObject({ status: 'done', score: '9.0' })
    expect(rows[0]?.transcript.startsWith('enx1.')).toBe(true)
    const record = await h.call(people.peopleTeam, 'GET', `/applications/${applicationId}/record`)
    expect(record.body.application.stage).not.toBe('sales_call')
    expect((await open('')).status).toBe(404)
  })

  it('shows the people team the transcript and the recording', async () => {
    expect((await h.call(people.manager, 'GET', `/sales-call/trials/${trialId}/calls`)).status).toBe(403)
    const review = await h.call(people.peopleTeam, 'GET', `/sales-call/trials/${trialId}/calls`)
    const calls = review.body.steps[0].calls as { id: string; status: string; transcript: string | null }[]
    expect(calls.map((c) => c.status).sort()).toEqual(['done', 'failed'])
    const graded = calls.find((c) => c.status === 'done')
    expect(graded?.transcript).toContain('Candidato: Oi Marta')
    const audio = await h.app.request(
      `/api/recruiting/sales-call/trials/${trialId}/calls/${graded?.id}/audio`,
      {
        headers: { cookie: h.cookie(people.peopleTeam) },
      },
    )
    expect(audio.status).toBe(200)
    expect(await audio.text()).toBe('audio-bytes')
    const exercise = await h.call(people.peopleTeam, 'GET', `/sales-call/trials/${trialId}/exercise`)
    expect(exercise.body.exercise.tests[0].content).toBe(
      'Peça o contato de quem decide e siga com essa pessoa.',
    )
  })

  it('puts the candidates side by side, for the people team only', async () => {
    expect((await h.call(people.manager, 'GET', '/sales-call/board')).status).toBe(403)
    const { body } = await h.call(people.peopleTeam, 'GET', '/sales-call/board')
    expect(body.rows).toHaveLength(1)
    expect(body.rows[0]).toMatchObject({
      trialId,
      applicationId,
      openingTitle: 'SDR Júnior',
      state: 'done',
      calls: [{ title: 'Diretora sem tempo', score: 8, durationSeconds: 240 }],
      exercise: { score: 10, delivered: true },
      stepsDone: 2,
      steps: 2,
      score: 9,
      rank: 1,
      ranked: 1,
      decision: 'advanced',
    })
    expect(JSON.stringify(body)).not.toContain('Oi Marta')
  })

  it('erases everything the candidate left when they ask', async () => {
    expect(
      (await h.app.request('/public/recruiting/trials/wrong-token/data', { method: 'DELETE' })).status,
    ).toBe(404)
    expect(await (await open('/data')).json()).toEqual({ stored: true })
    expect((await open('/data', 'DELETE')).status).toBe(200)
    expect([...voice.deleted].sort()).toEqual(['conv-1', 'conv-2'])
    const { rows } = await h.pool.query(
      `SELECT t.status, t.score, t.result, t.consent_at,
         (SELECT count(*)::int FROM recruiting_trial_calls WHERE trial_id = t.id) AS calls,
         (SELECT count(*)::int FROM recruiting_trial_exercise_tests WHERE trial_id = t.id) AS tests
       FROM recruiting_trials t WHERE t.id = $1`,
      [trialId],
    )
    expect(rows[0]).toEqual({
      status: 'failed',
      score: null,
      result: null,
      consent_at: null,
      calls: 0,
      tests: 0,
    })
    const events = await h.pool.query<{ type: string; summary: string; data: object }>(
      `SELECT type, summary, data FROM recruiting_application_events
       WHERE application_id = $1 AND type IN ('trial_done', 'trial_erased') ORDER BY type`,
      [applicationId],
    )
    expect(events.rows.map((row) => row.type)).toEqual(['trial_done', 'trial_erased'])
    expect(JSON.stringify(events.rows)).not.toMatch(/Nota 9|"score"/)
    expect(await (await open('/data')).json()).toEqual({ stored: false })
  })
})
