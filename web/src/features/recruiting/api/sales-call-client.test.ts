import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../../../api/fetch-json.js'
import { createHttpRecruitingClient } from './client.js'
import { buildExampleData } from './example-data.js'
import { exampleSalesCallIds } from './example-sales-call.js'
import { createMockRecruitingClient, silentWav } from './mock.js'
import { type ScenarioInput, scenarioInputSchema, scenarioSchema, trialCallsSchema } from './schemas.js'

const now = new Date('2026-12-15T15:00:00Z')

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const input: ScenarioInput = {
  title: 'Diretora sem tempo',
  kind: 'cold_call',
  difficulty: 'medium',
  personaName: 'Marta',
  personaRole: 'diretora',
  schoolName: 'Escola Exemplo',
  persona: {
    manner: 'Apressada e direta.',
    facts: ['A escola tem 400 alunos.'],
    objections: ['Agora não tenho tempo.'],
    acceptance: 'a pessoa oferece uma reunião curta com data',
  },
  briefing: ['A escola usa livros impressos.'],
  objective: 'Marcar uma reunião com data',
  scorecard: ['Fez uma abertura clara?', 'Marcou o próximo passo?'],
  evalPrompt: null,
  voiceId: null,
  estimatedMinutes: 5,
}

const serverScenario = { ...input, id: '00000000-0000-4000-8000-000000000999', status: 'active' }

const serverReview = {
  steps: [
    {
      step: 1,
      title: 'Diretora sem tempo',
      status: 'done',
      calls: [
        {
          id: '00000000-0000-4000-8000-000000000a01',
          trialId: '00000000-0000-4000-8000-000000000a00',
          step: 1,
          scenarioId: serverScenario.id,
          status: 'failed',
          conversationId: null,
          coaching: null,
          score: null,
          durationSeconds: null,
          error: 'no_conversation',
          startedAt: '2026-12-15T14:00:00.000Z',
          firstTurnAt: null,
          lastTurnAt: null,
          finishedAt: '2026-12-15T14:01:00.000Z',
          transcript: null,
        },
        {
          id: '00000000-0000-4000-8000-000000000a02',
          trialId: '00000000-0000-4000-8000-000000000a00',
          step: 1,
          scenarioId: serverScenario.id,
          status: 'done',
          conversationId: 'conversation-1',
          coaching: {
            strengths: ['Abriu bem [00:02].'],
            improvements: [],
            missed: [],
            score: 9,
            scorecard: [{ question: 'Fez uma abertura clara?', score: 9, justification: 'Disse o motivo.' }],
            objective: { outcome: 'met', headline: 'Reunião marcada', explanation: 'Aceitou a terça.' },
          },
          score: 9,
          durationSeconds: 180,
          error: null,
          startedAt: '2026-12-15T14:05:00.000Z',
          firstTurnAt: '2026-12-15T14:05:02.000Z',
          lastTurnAt: '2026-12-15T14:08:00.000Z',
          finishedAt: '2026-12-15T14:08:02.000Z',
          transcript: '[00:02] Contato: Escola Exemplo, bom dia.\n[00:05] Candidato: Oi Marta, tudo bem?',
        },
      ],
    },
    { step: 2, title: 'Retorno', status: 'pending', calls: [] },
  ],
}

describe('sales call schemas', () => {
  it('reads the scenarios and calls the server returns', () => {
    expect(scenarioSchema.parse(serverScenario).personaName).toBe('Marta')
    expect(trialCallsSchema.parse(serverReview).steps[0]?.calls).toHaveLength(2)
    expect(scenarioInputSchema.parse(input)).toEqual(input)
  })

  it('matches the example data', () => {
    const data = buildExampleData(now)
    for (const scenario of data.scenarios) scenarioSchema.parse(scenario)
    for (const review of Object.values(data.trialCalls)) trialCallsSchema.parse(review)
  })

  it('refuses an input the server would refuse', () => {
    expect(scenarioInputSchema.safeParse({ ...input, briefing: [] }).success).toBe(false)
    expect(scenarioInputSchema.safeParse({ ...input, estimatedMinutes: 31 }).success).toBe(false)
    expect(scenarioInputSchema.safeParse({ ...input, title: ' ' }).success).toBe(false)
  })
})

describe('http sales call client', () => {
  it('lists, adds and removes scenarios', async () => {
    const fetchFn = vi.fn(async (_path: string, init?: RequestInit) => {
      if (init?.method === 'POST') return jsonResponse({ scenario: serverScenario }, 201)
      if (init?.method === 'DELETE') return jsonResponse({ archived: true })
      return jsonResponse({ scenarios: [serverScenario] })
    })
    const client = createHttpRecruitingClient(fetchFn, '/base')
    expect(await client.listScenarios()).toHaveLength(1)
    expect((await client.addScenario(input)).id).toBe(serverScenario.id)
    await client.removeScenario('a/b')
    const calls = fetchFn.mock.calls as unknown as [string, RequestInit | undefined][]
    expect(calls.map(([path, init]) => `${init?.method ?? 'GET'} ${path}`)).toEqual([
      'GET /base/sales-call/scenarios',
      'POST /base/sales-call/scenarios',
      'DELETE /base/sales-call/scenarios/a%2Fb',
    ])
    expect(JSON.parse(String(calls[1]?.[1]?.body))).toEqual(input)
  })

  it('reads the calls of a trial and points at the recording', async () => {
    const fetchFn = vi.fn(async () => jsonResponse(serverReview))
    const client = createHttpRecruitingClient(fetchFn, '/base')
    const review = await client.getTrialCalls('t/1')
    expect(review.steps).toHaveLength(2)
    expect(fetchFn).toHaveBeenCalledWith('/base/sales-call/trials/t%2F1/calls', expect.anything())
    expect(client.callAudioUrl('t/1', 'c/1')).toBe('/base/sales-call/trials/t%2F1/calls/c%2F1/audio')
  })

  it('turns a forbidden answer into a typed error', async () => {
    const fetchFn = vi.fn(async () => jsonResponse({ error: 'forbidden' }, 403))
    const failure = await createHttpRecruitingClient(fetchFn)
      .listScenarios()
      .catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(ApiError)
    expect(failure).toMatchObject({ status: 403 })
  })
})

describe('mock sales call client', () => {
  it('adds a scenario, lists it and removes it', async () => {
    const client = createMockRecruitingClient({ now: () => now })
    const before = await client.listScenarios()
    const created = await client.addScenario(input)
    expect(created.status).toBe('active')
    expect((await client.listScenarios()).map((s) => s.id)).toEqual([...before.map((s) => s.id), created.id])
    await client.removeScenario(created.id)
    expect(await client.listScenarios()).toHaveLength(before.length)
    await expect(client.removeScenario(created.id)).rejects.toMatchObject({ status: 404 })
    await expect(client.addScenario({ ...input, scorecard: [] })).rejects.toMatchObject({ status: 400 })
  })

  it('serves the calls of the example trials', async () => {
    const client = createMockRecruitingClient({ now: () => now })
    const review = await client.getTrialCalls(exampleSalesCallIds.discountTrial)
    expect(review.steps[0]?.calls.map((call) => call.status)).toEqual(['failed', 'done'])
    await expect(client.getTrialCalls('missing')).rejects.toMatchObject({ status: 404 })
  })

  it('builds a silent wav of the call length', async () => {
    const wav = silentWav(2)
    expect(wav.type).toBe('audio/wav')
    expect(wav.size).toBe(44 + 16_000)
    const header = new TextDecoder().decode(new Uint8Array(await wav.arrayBuffer()).slice(0, 4))
    expect(header).toBe('RIFF')
  })
})
