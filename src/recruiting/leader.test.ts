import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  applicationSchema,
  leaderOpeningSchema,
  leaderOpeningsSchema,
  openingsListSchema,
} from '../../web/src/features/recruiting/api/schemas.js'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { createOpeningLeaderNotice, openingLeaderText } from '../slack/opening-leader.js'
import type { LeaderNews } from './leader-news.js'
import { fakeRecorder } from './recorder/fake-recorder.js'
import { createMemoryRecordingObjects } from './recorder/objects.js'
import { candidate, createHarness, type Harness } from './test-harness.js'

const reading = {
  summary: 'Contou a rotina de ligações com números e ainda não mostrou como acha quem decide.',
  signals: [{ kind: 'strength', text: 'Explica a meta batida com números.', atSeconds: 12 }],
  criteria: [
    { criterion: 'Vendas por telefone', evidence: 'shown', note: 'Dois anos com meta.', atSeconds: 12 },
    { criterion: 'Planilha', evidence: 'unclear', note: 'Citou relatórios.', atSeconds: null },
  ],
  verdict: { suggestion: 'advance', reason: 'Mostrou vendas por telefone com meta batida.' },
}

const readNews: Extract<LeaderNews, { kind: 'interview_read' }> = {
  kind: 'interview_read',
  leaderId: people.manager,
  openingId: 'opening-1',
  openingTitle: 'SDR',
  applicationId: 'application-1',
  candidateName: 'Camila Souza',
  stage: 'Dinâmica',
  next: 'Conversa com líder',
  nextIsLeader: true,
  decider: 'people_team',
  suggestion: 'advance',
  met: 4,
  total: 5,
}

describe('the leader notice in Slack', () => {
  it('says what the AI read, what it suggests and who decides, with the link', () => {
    expect(openingLeaderText.read(readNews, 'https://people.example.com/x')).toBe(
      [
        'A IA leu a dinâmica de *Camila Souza* para *SDR*.',
        'Mostrou 4 dos 5 requisitos. A IA sugere seguir para a conversa com você, e Gente decide.',
        '<https://people.example.com/x|Ler a entrevista na Colmeia>',
        '_Você recebe este aviso porque lidera a vaga._',
      ].join('\n'),
    )
    expect(
      openingLeaderText.read({ ...readNews, suggestion: 'reject', decider: 'leader', total: 0 }, 'u'),
    ).toContain('A IA sugere não seguir, e você decide.')
  })

  it('goes only to the leader of the opening, by direct message', async () => {
    const sent: { to: string; text: string }[] = []
    const notify = createOpeningLeaderNotice({
      core: {
        getPerson: async (id) =>
          id === people.manager
            ? {
                id,
                name: 'Otavio',
                preferredName: null,
                workEmail: 'Otavio@example.com',
                positionId: null,
                teamId: null,
                leaderId: null,
                status: 'active',
                startDate: null,
                endDate: null,
              }
            : undefined,
      },
      direct: {
        userByEmail: async (email) => (email === 'otavio@example.com' ? 'U1' : null),
        direct: async (to, message) => {
          sent.push({ to, text: message.text })
          return { channel: to, ts: '1' }
        },
      },
      baseUrl: 'https://people.example.com',
    })
    expect(await notify(readNews)).toBe(true)
    expect(sent).toEqual([
      {
        to: 'U1',
        text: expect.stringContaining(
          'https://people.example.com/me/openings/opening-1/applications/application-1',
        ),
      },
    ])
    expect(await notify({ ...readNews, leaderId: people.peer })).toBe(false)
  })
})

describe.skipIf(!testDatabaseUrl)('the leader follows the opening in Eu', () => {
  let h: Harness
  let clock = new Date('2026-12-16T13:00:00Z')
  const fake = fakeRecorder()
  const news: LeaderNews[] = []
  let applicationId = ''
  let openingId = ''

  beforeAll(async () => {
    h = await createHarness(
      { [people.peopleTeam]: [{ start: '2026-12-16T15:00:00Z', end: '2026-12-16T21:00:00Z' }] },
      {
        now: () => clock,
        recorder: {
          client: fake.recorder,
          objects: createMemoryRecordingObjects(),
          transcriber: null,
          guestEmail: 'recorder@example.com',
        },
        fetch: (async () => new Response(Buffer.from('video'))) as unknown as typeof fetch,
      },
    )
    h.recruiting.onLeaderNews(async (item) => {
      news.push(item)
    })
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
    clock = new Date('2026-12-17T11:58:30Z')
    await h.recruiting.interviewRecorder?.tick()
    clock = new Date('2026-12-17T13:01:00Z')
    fake.states.set('bot_1', { phase: 'ended', failure: null, recordedSeconds: 2520 })
    fake.transcripts.set('bot_1', [{ speaker: 'Camila', text: 'Eram 60 por dia.', atSeconds: 12 }])
    await h.recruiting.interviewRecorder?.tick()
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('tells the leader in Slack when the AI reads the interview', () => {
    expect(news).toEqual([
      expect.objectContaining({
        kind: 'interview_read',
        leaderId: people.manager,
        openingId,
        applicationId,
        candidateName: 'Camila Souza',
        decider: 'people_team',
        nextIsLeader: true,
        suggestion: 'advance',
        met: 1,
        total: 2,
      }),
    ])
  })

  it('lists the openings the leader asked for, with the newest reading on top', async () => {
    const mine = await h.call(people.manager, 'GET', '/mine')
    expect(mine.status).toBe(200)
    leaderOpeningsSchema.parse(mine.body)
    expect(mine.body.newReadings).toBe(1)
    expect(mine.body.openings).toEqual([
      expect.objectContaining({ id: openingId, group: 'open', newReadings: 1, applications: 1 }),
    ])
    expect(mine.body.latest).toMatchObject({
      applicationId,
      name: 'Camila Souza',
      summary: reading.summary,
      decider: 'people_team',
      nextIsYou: true,
      met: 1,
      total: 2,
      durationSeconds: 2520,
    })
    expect(mine.body.activity.map((item: { kind: string }) => item.kind)).toContain('interview_verdict')
    const peer = await h.call(people.peer, 'GET', '/mine')
    expect(peer.body.openings).toEqual([])
  })

  it('shows the opening to the leader with the funnel and the new reading', async () => {
    const page = await h.call(people.manager, 'GET', `/mine/${openingId}`)
    expect(page.status).toBe(200)
    leaderOpeningSchema.parse(page.body)
    expect(page.body.newReadings).toEqual([
      expect.objectContaining({ applicationId, stage: expect.any(String), suggestion: 'advance' }),
    ])
    expect(page.body.withYou).toEqual([])
    expect(page.body.stages.map((stage: { owner: string }) => stage.owner)).toContain('leader')
    expect((await h.call(people.peer, 'GET', `/mine/${openingId}`)).status).toBe(404)
  })

  it('opens inside the team only for who leads it, and in the company area for the people team', async () => {
    const paths = [`/openings/${openingId}/request`, `/applications/${applicationId}`]
    expect((await h.call(people.peopleTeam, 'GET', `/mine/${openingId}`)).status).toBe(404)
    expect((await h.call(people.peopleTeam, 'GET', `/openings/${openingId}`)).status).toBe(200)
    expect((await h.call(people.director, 'GET', `/mine/${openingId}`)).status).toBe(200)
    for (const path of paths) {
      expect((await h.call(people.peopleTeam, 'GET', `${path}?scope=team`)).status).toBe(404)
      expect((await h.call(people.peopleTeam, 'GET', path)).status).toBe(200)
      expect((await h.call(people.manager, 'GET', `${path}?scope=team`)).status).toBe(200)
      expect((await h.call(people.director, 'GET', `${path}?scope=team`)).status).toBe(200)
    }
  })

  it('gives the people team one decision per candidate and the whole journey on the page', async () => {
    const list = await h.call(people.peopleTeam, 'GET', '/openings?status=open')
    openingsListSchema.parse(list.body)
    const row = list.body.openings.find((item: { id: string }) => item.id === openingId)
    expect(row.verdicts).toEqual([
      expect.objectContaining({
        applicationId,
        name: 'Camila Souza',
        nextLeader: 'Otavio',
        met: 1,
        total: 2,
      }),
    ])
    expect(row.now?.summary ?? '').not.toContain('espera você')

    const page = await h.call(people.peopleTeam, 'GET', `/applications/${applicationId}`)
    applicationSchema.parse(page.body)
    expect(page.body.stageDecision).toMatchObject({ id: row.verdicts[0].id, nextLeader: 'Otavio' })
    expect(page.body.opening.leader).toEqual({ id: people.manager, name: 'Otavio' })
    const kinds = page.body.timeline.map((item: { kind: string }) => item.kind)
    expect(kinds).toEqual(
      expect.arrayContaining(['applied', 'screening', 'assessment', 'messages', 'interview']),
    )
    expect(page.body.timeline.find((item: { kind: string }) => item.kind === 'interview')).toMatchObject({
      met: 1,
      total: 2,
      durationSeconds: 2520,
      target: { tab: 'interview' },
    })

    const leader = await h.call(people.manager, 'GET', `/applications/${applicationId}`)
    expect(leader.body.stageDecision).toBeNull()
    expect(leader.body.timeline.length).toBe(page.body.timeline.length)
    expect(leader.body.evidence.interviews[0].verdict).toEqual(reading.verdict)
  })

  it('tells the leader when the people team moves the candidate to the conversation', async () => {
    const list = await h.call(people.peopleTeam, 'GET', '/openings?status=open')
    const row = list.body.openings.find((item: { id: string }) => item.id === openingId)
    const decided = await h.call(people.peopleTeam, 'POST', `/decisions/${row.verdicts[0].id}`, {
      optionId: 'advance',
    })
    expect(decided.status).toBeLessThan(300)
    expect(news.at(-1)).toMatchObject({ kind: 'moved_to_leader', applicationId, leaderId: people.manager })
    const page = await h.call(people.manager, 'GET', `/mine/${openingId}`)
    leaderOpeningSchema.parse(page.body)
    expect(page.body.newReadings).toEqual([])
    expect(page.body.withYou).toEqual([
      expect.objectContaining({ applicationId, previous: expect.objectContaining({ met: 1, total: 2 }) }),
    ])
  })

  it('lets the leader approve for the offer from the reading of the conversation', async () => {
    const before = await h.call(people.manager, 'GET', `/openings/${openingId}`)
    const book = before.body.decisions.find((item: { options: { id: string }[] }) =>
      item.options.some((option) => option.id === 'book'),
    )
    if (book) await h.call(people.manager, 'POST', `/decisions/${book.id}`, { optionId: 'book' })
    const record = await h.call(people.peopleTeam, 'GET', `/applications/${applicationId}/record`)
    const leaderInterview = record.body.interviews.find(
      (interview: { stage: string; status: string }) =>
        interview.stage === record.body.application.stage && interview.status === 'scheduled',
    )
    expect(leaderInterview).toBeDefined()
    clock = new Date(Date.parse(leaderInterview.startsAt) - 60_000)
    await h.recruiting.interviewRecorder?.tick()
    const bot = `bot_${fake.joins.length}`
    clock = new Date(Date.parse(leaderInterview.endsAt) + 60_000)
    fake.states.set(bot, { phase: 'ended', failure: null, recordedSeconds: 1800 })
    fake.transcripts.set(bot, [{ speaker: 'Camila', text: 'Topo começar em janeiro.', atSeconds: 5 }])
    await h.recruiting.interviewRecorder?.tick()
    expect(news.at(-1)).toMatchObject({ kind: 'interview_read', decider: 'leader' })

    const opening = await h.call(people.manager, 'GET', `/openings/${openingId}`)
    const decision = opening.body.decisions.find((item: { title: string }) =>
      item.title.startsWith('Decidir'),
    )
    expect(decision).toBeDefined()
    const decided = await h.call(people.manager, 'POST', `/decisions/${decision.id}`, { optionId: 'advance' })
    expect(decided.status).toBeLessThan(300)
    const after = await h.call(people.peopleTeam, 'GET', `/applications/${applicationId}/record`)
    expect(after.body.application.stage).toBe('offer')
  })
})
