import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../../core/fixtures.js'
import { testDatabaseUrl } from '../../db/test-database.js'
import { candidate, createHarness, type Harness } from '../test-harness.js'
import type { MeetingRecorder, RecorderState, TranscriptLine } from './client.js'
import { createMemoryRecordingObjects } from './objects.js'

function fakeRecorder() {
  const joins: { meetingUrl: string; endsAt: string; reference: string }[] = []
  const states = new Map<string, RecorderState>()
  const transcripts = new Map<string, TranscriptLine[]>()
  const erased: string[] = []
  const recorder: MeetingRecorder = {
    async join(input) {
      joins.push(input)
      const botId = `bot_${joins.length}`
      states.set(botId, { phase: 'waiting', failure: null, recordedSeconds: null })
      return { botId }
    },
    async state(botId) {
      return states.get(botId) ?? { phase: 'waiting', failure: null, recordedSeconds: null }
    },
    async transcript(botId) {
      return transcripts.get(botId) ?? []
    },
    async recording(botId) {
      return states.get(botId)?.phase === 'ended'
        ? { url: `https://files.example.com/${botId}.mp4`, startedAtMs: 0 }
        : null
    },
    async erase(botId) {
      erased.push(botId)
    },
  }
  return { recorder, joins, states, transcripts, erased }
}

const video = Buffer.from(Array.from({ length: 3000 }, (_, index) => index % 251))

const reading = {
  summary: 'Contou a rotina de ligações com números e ainda não mostrou como acha quem decide.',
  signals: [
    { kind: 'strength', text: 'Explica a meta batida com números.', atSeconds: 12 },
    { kind: 'to_check', text: 'Não perguntou quem decide a compra.', atSeconds: null },
  ],
  criteria: [
    { criterion: 'Vendas por telefone', evidence: 'shown', note: 'Dois anos com meta.', atSeconds: 12 },
  ],
  verdict: { suggestion: 'advance', reason: 'Mostrou vendas por telefone com meta batida.' },
}

describe.skipIf(!testDatabaseUrl)('the recorder joins the interviews Colmeia books', () => {
  let h: Harness
  let clock = new Date('2026-12-16T13:00:00Z')
  const fake = fakeRecorder()
  const objects = createMemoryRecordingObjects()
  let applicationId = ''
  let interviewId = ''
  let openingId = ''

  beforeAll(async () => {
    h = await createHarness(
      { [people.peopleTeam]: [{ start: '2026-12-16T15:00:00Z', end: '2026-12-16T21:00:00Z' }] },
      {
        now: () => clock,
        recorder: { client: fake.recorder, objects, transcriber: null, guestEmail: 'recorder@example.com' },
        fetch: (async (url: string) => {
          if (String(url).startsWith('https://files.example.com/')) return new Response(video)
          return new Response('not found', { status: 404 })
        }) as unknown as typeof fetch,
      },
    )
    const opening = await h.openOpening()
    openingId = opening.id
    const body = candidate('Camila Souza', 'camila@example.com')
    await h.apply(opening.slug, body)
    applicationId = await h.applicationIdOf(body.email)
    await h.recruiting.screening.screenPending()
    await h.call(people.peopleTeam, 'POST', `/applications/${applicationId}/messages/inbound`, {
      channel: 'whatsapp',
      body: 'Topo a faixa e posso de terça a quinta.',
    })
    h.gateway.answer('recruiting.interview_reading', reading)
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('tells the candidate the interview is recorded and invites the recorder', async () => {
    const event = h.calendar.events.at(-1)
    expect(event?.guestEmails).toEqual(['camila@example.com', 'recorder@example.com'])
    expect(event?.description).toContain('será gravada e transcrita')
    expect(event?.description).not.toContain('WhatsApp')
    expect(h.messenger.sent.at(-1)?.body).toContain('A conversa será gravada')
    const record = await h.call(people.peopleTeam, 'GET', `/applications/${applicationId}/record`)
    interviewId = record.body.interviews[0].id
    const page = await h.call(people.peopleTeam, 'GET', `/applications/${applicationId}`)
    expect(page.body.evidence.interviews).toEqual([
      expect.objectContaining({ id: interviewId, recording: 'scheduled', transcript: false, video: false }),
    ])
  })

  it('sends the recorder two minutes before the interview, once', async () => {
    await h.recruiting.interviewRecorder?.tick()
    expect(fake.joins).toEqual([])
    clock = new Date('2026-12-17T11:58:30Z')
    await h.recruiting.interviewRecorder?.tick()
    await h.recruiting.interviewRecorder?.tick()
    expect(fake.joins).toEqual([
      {
        meetingUrl: 'https://meet.example.com/fake-event-1',
        endsAt: '2026-12-17T13:00:00.000Z',
        reference: `interview:${interviewId}`,
      },
    ])
    fake.states.set('bot_1', { phase: 'recording', failure: null, recordedSeconds: null })
    await h.recruiting.interviewRecorder?.tick()
    const page = await h.call(people.manager, 'GET', `/applications/${applicationId}`)
    expect(page.body.evidence.interviews[0].recording).toBe('recording')
  })

  it('keeps the video sealed, writes the reading on the candidate page and erases the recorder copy', async () => {
    clock = new Date('2026-12-17T13:01:00Z')
    fake.states.set('bot_1', { phase: 'ended', failure: null, recordedSeconds: 1800 })
    fake.transcripts.set('bot_1', [
      { speaker: 'Thaliny', text: 'Como era a rotina de ligações?', atSeconds: 5 },
      { speaker: 'Camila', text: 'Eram 60 por dia, com meta de visitas.', atSeconds: 12 },
    ])
    await h.recruiting.interviewRecorder?.tick()
    expect(fake.erased).toEqual(['bot_1'])
    const [stored] = [...objects.objects.values()]
    expect(stored).toBeDefined()
    expect((stored as Buffer).includes(video.subarray(0, 64))).toBe(false)
    const prompt =
      h.gateway.calls.find((call) => call.feature === 'recruiting.interview_reading')?.prompt ?? ''
    expect(prompt).toContain('[00:12] Camila: Eram 60 por dia')
    expect(prompt).toContain('Interviewers: Thaliny')

    const leader = await h.call(people.manager, 'GET', `/applications/${applicationId}`)
    expect(leader.body.evidence.interviews[0]).toMatchObject({
      recording: 'done',
      durationSeconds: 1800,
      summary: reading.summary,
      signals: reading.signals,
      transcript: false,
      video: false,
    })
    const team = await h.call(people.peopleTeam, 'GET', `/applications/${applicationId}`)
    expect(team.body.evidence.interviews[0]).toMatchObject({ transcript: true, video: true })
    const record = await h.call(people.peopleTeam, 'GET', `/applications/${applicationId}/record`)
    expect(record.body.events.map((e: { type: string }) => e.type)).toContain('interview_recorded')
  })

  it('asks whoever runs the interview to decide, with the suggestion from the reading', async () => {
    const page = await h.call(people.peopleTeam, 'GET', `/openings/${openingId}`)
    const decision = page.body.decisions.find((d: { title: string }) => d.title.startsWith('Decidir'))
    expect(decision).toMatchObject({
      title: expect.stringContaining('de Camila'),
      detail: 'A IA leu a entrevista e sugere seguir: Mostrou vendas por telefone com meta batida.',
      options: [
        expect.objectContaining({ id: 'advance', primary: true }),
        expect.objectContaining({ id: 'reject', primary: false }),
      ],
    })
    const peer = await h.call(people.peer, 'GET', `/openings/${openingId}`)
    expect(peer.body.decisions ?? []).not.toContainEqual(expect.objectContaining({ id: decision.id }))
    const before = await h.call(people.peopleTeam, 'GET', `/applications/${applicationId}/record`)
    const stage = before.body.application.stage
    const decided = await h.call(people.peopleTeam, 'POST', `/decisions/${decision.id}`, {
      optionId: 'advance',
    })
    expect(decided.status).toBeLessThan(300)
    const after = await h.call(people.peopleTeam, 'GET', `/applications/${applicationId}/record`)
    expect(after.body.application.stage).not.toBe(stage)
    const again = await h.call(people.peopleTeam, 'GET', `/openings/${openingId}`)
    expect(again.body.decisions.map((d: { id: string }) => d.id)).not.toContain(decision.id)
  })

  it('opens the transcript and the video only to the people team and the interviewers', async () => {
    expect((await h.call(people.manager, 'GET', `/interviews/${interviewId}/transcript`)).status).toBe(403)
    expect((await h.call(people.peer, 'GET', `/interviews/${interviewId}/transcript`)).status).toBe(404)
    const transcript = await h.call(people.peopleTeam, 'GET', `/interviews/${interviewId}/transcript`)
    expect(transcript.body.lines).toHaveLength(2)

    const path = `/api/recruiting/interviews/${interviewId}/recording`
    const denied = await h.app.request(path, { headers: { cookie: h.cookie(people.manager) } })
    expect(denied.status).toBe(403)
    const whole = await h.app.request(path, { headers: { cookie: h.cookie(people.peopleTeam) } })
    expect(whole.status).toBe(200)
    expect(Buffer.from(await whole.arrayBuffer()).equals(video)).toBe(true)
    const part = await h.app.request(path, {
      headers: { cookie: h.cookie(people.peopleTeam), range: 'bytes=1000-1499' },
    })
    expect(part.status).toBe(206)
    expect(part.headers.get('content-range')).toBe('bytes 1000-1499/3000')
    expect(Buffer.from(await part.arrayBuffer()).equals(video.subarray(1000, 1500))).toBe(true)
    const outside = await h.app.request(path, {
      headers: { cookie: h.cookie(people.peopleTeam), range: 'bytes=5000-' },
    })
    expect(outside.status).toBe(416)

    const { rows } = await h.pool.query<{ field: string }>(
      `SELECT DISTINCT field FROM read_audit WHERE subject_kind = 'candidate' AND field LIKE 'interview_%'`,
    )
    expect(rows.map((row) => row.field).sort()).toEqual([
      'interview_file_key',
      'interview_reading',
      'interview_transcript',
    ])
  })

  it('erases the video and the recording when asked', async () => {
    await h.recruiting.interviewRecorder?.erase(interviewId)
    expect(objects.objects.size).toBe(0)
    const page = await h.call(people.peopleTeam, 'GET', `/applications/${applicationId}`)
    expect(page.body.evidence.interviews[0]).toMatchObject({ recording: 'scheduled', summary: null })
  })
})

describe.skipIf(!testDatabaseUrl)('an interview the recorder could not join', () => {
  let h: Harness
  let clock = new Date('2026-12-16T13:00:00Z')
  const fake = fakeRecorder()

  beforeAll(async () => {
    h = await createHarness(
      { [people.peopleTeam]: [{ start: '2026-12-16T15:00:00Z', end: '2026-12-16T21:00:00Z' }] },
      {
        now: () => clock,
        recorder: {
          client: fake.recorder,
          objects: createMemoryRecordingObjects(),
          transcriber: null,
          guestEmail: null,
        },
      },
    )
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('says on the candidate page why there is no recording', async () => {
    const opening = await h.openOpening()
    const body = candidate('Leo Reis', 'leo@example.com')
    await h.apply(opening.slug, body)
    const id = await h.applicationIdOf(body.email)
    await h.recruiting.screening.screenPending()
    await h.call(people.peopleTeam, 'POST', `/applications/${id}/messages/inbound`, {
      channel: 'whatsapp',
      body: 'Topo a faixa e posso de terça a quinta.',
    })
    expect(h.calendar.events.at(-1)?.guestEmails).toEqual(['leo@example.com'])
    clock = new Date('2026-12-17T12:03:00Z')
    await h.recruiting.interviewRecorder?.tick()
    fake.states.set('bot_1', { phase: 'failed', failure: 'request_to_join_denied', recordedSeconds: null })
    await h.recruiting.interviewRecorder?.tick()
    const page = await h.call(people.peopleTeam, 'GET', `/applications/${id}`)
    expect(page.body.evidence.interviews[0]).toMatchObject({
      recording: 'failed',
      failure: 'Ninguém deixou o gravador entrar na sala.',
    })
    expect(fake.erased).toEqual(['bot_1'])
  })
})
