import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AgentActionLog } from '../agents/actions.js'
import { SessionStore } from '../auth/sessions.js'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { SlackDoor } from '../slack/door.js'
import { SlackThreads } from '../slack/threads.js'
import type { SlackDirect, SlackMessage, SlackWebApi } from '../slack/web-api.js'
import { fakeRecorder } from './recorder/fake-recorder.js'
import { createMemoryRecordingObjects } from './recorder/objects.js'
import type { OpeningApprovalSlack } from './slack-approval.js'
import { candidate, createHarness, type Harness, NOW } from './test-harness.js'

function fakeSlack() {
  const updated: { ts: string; message: SlackMessage }[] = []
  const directs: { user: string; message: SlackMessage; ts: string }[] = []
  const api: SlackWebApi = {
    async post() {
      return { ts: '90.000' }
    },
    async update(_channel, ts, message) {
      updated.push({ ts, message })
    },
    async userEmail(userId) {
      return userId === 'U_PEOPLE' ? 'thaliny@example.com' : null
    },
  }
  const direct: SlackDirect = {
    async userByEmail(email) {
      return email === 'thaliny@example.com' ? 'U_PEOPLE' : null
    },
    async direct(user, message) {
      const ts = `5${directs.length}.000`
      directs.push({ user, message, ts })
      return { channel: `D-${user}`, ts }
    },
  }
  return { api, direct, updated, directs }
}

const buttonsOf = (message: SlackMessage | undefined) =>
  (
    (message?.blocks ?? []).find((block) => block.type === 'actions') as {
      elements: { text: { text: string }; value: string }[]
    }
  ).elements

const reading = (suggestion: 'advance' | 'reject', reason: string) => ({
  summary: 'Contou a rotina de atendimento com números.',
  signals: [{ kind: 'strength', text: 'Explica a meta batida com números.', atSeconds: 12 }],
  criteria: [{ criterion: 'Atendimento', evidence: 'shown', note: 'Dois anos com meta.', atSeconds: 12 }],
  verdict: { suggestion, reason },
})

type Decision = { id: string; title: string; options: { id: string }[] }

describe.skipIf(!testDatabaseUrl)('the whole hiring flow, from the leader request to the feedback', () => {
  let h: Harness
  let clock = new Date('2026-12-16T13:00:00Z')
  const recorder = fakeRecorder()
  const slack = fakeSlack()
  let door: SlackDoor
  let approval: OpeningApprovalSlack
  let openingId = ''
  let slug = ''
  let hiredId = ''
  let screenedOutId = ''
  let weakTestId = ''

  const decisionsOf = async (as: string) =>
    ((await h.call(as, 'GET', `/openings/${openingId}`)).body.decisions ?? []) as Decision[]
  const recordOf = async (id: string) =>
    (await h.call(people.peopleTeam, 'GET', `/applications/${id}/record`)).body

  const runInterview = async (id: string, verdict: ReturnType<typeof reading>) => {
    const record = await recordOf(id)
    const interview = record.interviews.find(
      (item: { stage: string; status: string }) =>
        item.stage === record.application.stage && item.status === 'scheduled',
    )
    expect(interview).toBeDefined()
    h.gateway.answer('recruiting.interview_reading', verdict)
    clock = new Date(Date.parse(interview.startsAt) - 60_000)
    await h.recruiting.interviewRecorder?.tick()
    const bot = `bot_${recorder.joins.length}`
    clock = new Date(Date.parse(interview.endsAt) + 60_000)
    recorder.states.set(bot, { phase: 'ended', failure: null, recordedSeconds: 1800 })
    recorder.transcripts.set(bot, [
      { speaker: 'Camila', text: 'Atendia 60 clientes por dia.', atSeconds: 12 },
    ])
    await h.recruiting.interviewRecorder?.tick()
  }

  beforeAll(async () => {
    h = await createHarness(
      {},
      {
        now: () => clock,
        sourcing: { baseUrl: 'https://people.example.com', secret: 's'.repeat(32), searchOnOpen: true },
        recorder: {
          client: recorder.recorder,
          objects: createMemoryRecordingObjects(),
          transcriber: null,
          guestEmail: 'recorder@example.com',
        },
        fetch: (async () => new Response(Buffer.from('video'))) as unknown as typeof fetch,
      },
    )
    h.gateway.answer('recruiting.sourcing_search', {
      people: [
        {
          name: 'Rita Lopes',
          city: 'Rio de Janeiro',
          headline: 'Atendimento ao cliente',
          profileUrl: 'https://example.org/rita',
          foundWhere: 'Site pessoal',
          why: 'Atende clientes por WhatsApp há dois anos.',
          publicEmail: 'rita@example.org',
        },
      ],
    })
    h.gateway.answer('recruiting.sourcing_outreach', {
      subject: 'Vaga de SDR Júnior',
      opening: 'Oi! Vi seu trabalho com atendimento e lembrei da nossa vaga.',
    })
    const sessions = new SessionStore(h.pool)
    const threads = new SlackThreads(h.pool)
    approval = h.recruiting.approvalSlack({
      direct: slack.direct,
      threads,
      roles: sessions,
      baseUrl: 'https://people.example.com',
    })
    await h.pool.query("DELETE FROM recruiting_settings WHERE key = 'opening_approval_delivery'")
    door = new SlackDoor({
      api: slack.api,
      threads,
      gateway: h.gateway,
      actions: new AgentActionLog(h.pool),
      viewerByEmail: async (email) =>
        email === 'thaliny@example.com' ? sessions.viewerOf(people.peopleTeam) : undefined,
      handlers: [approval.handler()],
      signInUrl: 'https://people.example.com',
    })
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('1. the leader asks for an opening and answers what the draft needs', async () => {
    const requested = await h.call(people.manager, 'POST', '/requests', { text: 'Preciso de um SDR júnior.' })
    expect(requested.status).toBeLessThan(300)
    openingId = requested.body.opening.id
    const answered = await h.call(people.manager, 'POST', `/openings/${openingId}/answers`, {
      answers: [{ questionId: 'onsite', answer: '3' }],
    })
    expect(answered.status).toBeLessThan(300)
    const draft = await h.call(people.peopleTeam, 'GET', `/openings/${openingId}/draft`)
    expect(draft.body.opening.status).toBe('awaiting_approval')
  })

  it('2. the people team approves on the Slack card and the opening goes public', async () => {
    expect(await approval.announce()).toBe(1)
    const card = slack.directs.at(-1)
    expect(buttonsOf(card?.message).map((button) => button.text.text)).toEqual(['Aprovar', 'Pedir ajuste'])
    await door.handle({
      type: 'interactive',
      payload: {
        type: 'block_actions',
        user: { id: 'U_PEOPLE' },
        channel: { id: 'D-U_PEOPLE' },
        message: { ts: card?.ts },
        actions: [{ value: buttonsOf(card?.message)[0]?.value }],
      },
    })
    expect(slack.updated.at(-1)?.message.text).toContain('Você aprovou')
    const opened = await h.call(people.peopleTeam, 'GET', `/openings/${openingId}/draft`)
    expect(opened.body.opening.status).toBe('open')
    slug = opened.body.opening.slug
    expect(slug).toBeTruthy()
    const listed = await h.recruiting.openingsSource.listPublished()
    expect(listed.map((opening) => opening.slug)).toContain(slug)
  })

  it('3. the AI prospects on its own once the opening is open and asks before writing', async () => {
    await expect
      .poll(
        async () =>
          (await h.call(people.peopleTeam, 'GET', `/openings/${openingId}/prospects`)).body.prospects,
      )
      .toHaveLength(1)
  })

  it('4. candidates apply on the public page with the written test', async () => {
    const page = await h.app.request(`/public/recruiting/openings/${slug}/assessment`)
    expect(page.status).toBe(200)
    const camila = candidate('Camila Souza', 'camila@example.com')
    expect((await h.apply(slug, camila)).status).toBeLessThan(300)
    const rui = candidate('Rui Lima', 'rui@example.com', { resumeText: 'Atendimento, mora em Manaus.' })
    expect((await h.apply(slug, rui)).status).toBeLessThan(300)
    const iara = candidate('Iara Dias', 'iara@example.com', { assessmentAnswer: 'resposta genérica' })
    expect((await h.apply(slug, iara)).status).toBeLessThan(300)
    hiredId = await h.applicationIdOf(camila.email)
    weakTestId = await h.applicationIdOf(iara.email)
    screenedOutId = await h.applicationIdOf(rui.email)
  })

  it('5. the AI screens the profile and grades the written test', async () => {
    expect(await h.recruiting.screening.screenPending()).toBe(3)
    const camila = await recordOf(hiredId)
    expect(camila.application.status).not.toBe('rejected')
    expect(camila.application).toMatchObject({ stage: 'conversation', score: 8.5 })
    const rui = await recordOf(screenedOutId)
    expect(rui.application).toMatchObject({ status: 'rejected', rejectedStage: 'screening' })
    const iara = await recordOf(weakTestId)
    expect(iara.application).toMatchObject({ status: 'rejected', rejectedStage: 'assessment', score: 4.5 })
  })

  it('6. the AI talks on WhatsApp and books the people team interview', async () => {
    const reply = await h.call(people.peopleTeam, 'POST', `/applications/${hiredId}/messages/inbound`, {
      channel: 'whatsapp',
      body: 'Topo a faixa e posso de terça a quinta.',
    })
    expect(reply.status).toBeLessThan(300)
    const record = await recordOf(hiredId)
    expect(record.application.stage).toBe('people_interview')
    expect(
      record.interviews.some((item: { stage: string; status: string }) => item.stage === 'people_interview'),
    ).toBe(true)
    expect(h.calendar.events.length).toBeGreaterThan(0)
  })

  it('7. the recorder joins, the AI reads the interview and the people team decides', async () => {
    await runInterview(hiredId, reading('advance', 'Mostrou atendimento com meta batida.'))
    const page = await h.call(people.peopleTeam, 'GET', `/applications/${hiredId}`)
    expect(page.body.evidence.interviews[0]).toMatchObject({ recording: 'done' })
    const decision = (await decisionsOf(people.peopleTeam)).find((item) => item.title.startsWith('Decidir'))
    expect(decision).toBeDefined()
    const decided = await h.call(people.peopleTeam, 'POST', `/decisions/${decision?.id}`, {
      optionId: 'advance',
    })
    expect(decided.status).toBeLessThan(300)
    expect((await recordOf(hiredId)).application.stage).toBe('leader_interview')
  })

  it('8. the leader books, the AI reads the leader interview and the leader approves for the offer', async () => {
    const book = (await decisionsOf(people.manager)).find((item) =>
      item.options.some((option) => option.id === 'book'),
    )
    expect(book).toBeDefined()
    await h.call(people.manager, 'POST', `/decisions/${book?.id}`, { optionId: 'book' })
    await runInterview(hiredId, reading('advance', 'Topa começar em janeiro.'))
    const decision = (await decisionsOf(people.manager)).find((item) => item.title.startsWith('Decidir'))
    expect(decision).toBeDefined()
    const decided = await h.call(people.manager, 'POST', `/decisions/${decision?.id}`, {
      optionId: 'advance',
    })
    expect(decided.status).toBeLessThan(300)
    expect((await recordOf(hiredId)).application.stage).toBe('offer')
  })

  it('9. the people team hires from the offer', async () => {
    const hired = await h.call(people.peopleTeam, 'POST', `/applications/${hiredId}/hire`)
    expect(hired.status).toBeLessThan(300)
    expect(hired.body.application.status).toBe('hired')
  })

  it('10. the people team sends the feedback to who did not go on', async () => {
    const pending = await h.call(
      people.peopleTeam,
      'GET',
      `/openings/${openingId}/applications?feedback=pending`,
    )
    const ids = pending.body.applications.map((item: { id: string }) => item.id)
    expect(ids).toEqual(expect.arrayContaining([screenedOutId, weakTestId]))
    const before = h.messenger.sent.length
    for (const id of ids) {
      await h.call(people.peopleTeam, 'POST', `/applications/${id}/feedback/approve`, {
        text: 'Agradecemos a conversa.',
      })
    }
    await h.pool.query('UPDATE recruiting_applications SET feedback_due_at = $1 WHERE id = ANY($2::uuid[])', [
      NOW,
      ids,
    ])
    expect(await h.recruiting.funnel.sendDueFeedback()).toBe(ids.length)
    const messages = h.messenger.sent.slice(before)
    expect(messages.length).toBe(ids.length)
    const record = await recordOf(screenedOutId)
    expect(record.events.map((event: { type: string }) => event.type)).toContain('feedback_sent')
  })
})
