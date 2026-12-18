import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFakeGateway } from '../agents/fake-gateway.js'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from '../server/app.js'
import type { SlackRequestHandler } from '../slack/door.js'
import { SlackThreads } from '../slack/threads.js'
import { createPulseModule, type PulseModule } from './index.js'
import { batchesOf, starterQuestions } from './model.js'
import { parseWithoutAgent } from './reader.js'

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

const teams = {
  product: '00000000-0000-4000-8000-0000000000b1',
  sales: '00000000-0000-4000-8000-0000000000b2',
}

const member = (n: number) => `00000000-0000-4000-8000-0000000001${String(n).padStart(2, '0')}`

const person = (id: string, name: string, leaderId: string | null, teamId: string | null): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: null,
  teamId,
  leaderId,
  status: 'active',
  startDate: '2025-01-06',
  endDate: null,
})

const productNames = ['Bruna', 'Caio', 'Davi', 'Elis', 'Fabio', 'Gabi']

describe('climate surveys and pulses', () => {
  it('asks the questions in batches of at most four and ends a batch at each open question', () => {
    expect(batchesOf(starterQuestions.survey).map((batch) => batch.length)).toEqual([4, 4, 4, 1])
    expect(batchesOf(starterQuestions.pulse).map((batch) => batch.length)).toEqual([3])
  })

  it('reads a reply without the agent by the numbers in order or by question number', () => {
    const questions = starterQuestions.pulse
    expect(parseWithoutAgent(questions, { values: {}, texts: {} }, '4 e 2, falta foco')).toEqual({
      draft: { values: { wellbeing: 4, workload: 2 }, texts: { help: '4 e 2, falta foco' } },
      followUp: null,
    })
    expect(parseWithoutAgent(questions, { values: {}, texts: {} }, '2: 5, 1: 3').draft.values).toEqual({
      wellbeing: 3,
      workload: 5,
    })
  })
})

describe.skipIf(!testDatabaseUrl)('climate surveys and pulses over Slack', () => {
  let pool: Pool
  let close: () => Promise<void>
  let core: CoreStore
  let app: ReturnType<typeof createApp>
  let pulse: PulseModule
  let handler: SlackRequestHandler
  let threads: SlackThreads
  let sessions: SessionStore
  let clock = new Date('2027-03-01T12:00:00Z')
  let surveyId = ''
  const gateway = createFakeGateway()
  const sent: { userId: string; text: string; channel: string; ts: string }[] = []

  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: {
        cookie: `colmeia_session=${(await sessions.create(as)).token}`,
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, body: await response.json() }
  }

  const sentTo = (name: string) => sent.filter((message) => message.userId === `U-${name}@example.com`)
  const threadOf = async (name: string) => {
    const first = sentTo(name)[0]
    if (!first) throw new Error(`nothing sent to ${name}`)
    const thread = await threads.byThread(first.channel, first.ts)
    if (!thread) throw new Error(`no thread for ${name}`)
    return thread.subjectRef
  }
  const as = (id: string) => ({ personId: id, roles: ['employee' as const] })

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const vault = await createTestVault(pool)
    core = new CoreStore(pool, vault)
    sessions = new SessionStore(pool, () => clock.getTime())
    await core.upsertPerson(person(people.ceo, 'Ana', null, null))
    await core.upsertPerson(person(people.director, 'Diana', people.ceo, null))
    await core.upsertPerson(person(people.manager, 'Marcos', people.director, null))
    await core.upsertPerson(person(people.peopleTeam, 'Lia', people.ceo, null))
    await core.upsertPerson(person(people.admin, 'Otto', people.ceo, null))
    await core.upsertTeam({ id: teams.product, name: 'Produto', parentId: null, leadId: people.manager })
    await core.upsertTeam({ id: teams.sales, name: 'Vendas', parentId: null, leadId: people.director })
    await core.upsertPerson(person(people.manager, 'Marcos', people.director, teams.product))
    for (const [index, name] of productNames.entries()) {
      await core.upsertPerson(person(member(index), name, people.manager, teams.product))
    }
    await core.upsertPerson(person(member(20), 'Rui', people.director, teams.sales))
    await core.upsertPerson(person(member(21), 'Sara', people.director, teams.sales))
    await sessions.grantRole(people.peopleTeam, 'people_team')
    await sessions.grantRole(people.admin, 'admin')
    threads = new SlackThreads(pool)
    pulse = createPulseModule({
      pool,
      core,
      vault,
      gateway,
      slack: {
        direct: {
          userByEmail: async (email) => `U-${email}`,
          direct: async (userId, message) => {
            const posted = { userId, text: message.text, channel: `D-${userId}`, ts: String(sent.length + 1) }
            sent.push(posted)
            return { channel: posted.channel, ts: posted.ts }
          },
        },
        threads,
      },
      baseUrl: config.baseUrl,
      now: () => clock,
      timeZone: 'America/Sao_Paulo',
    })
    handler = pulse.slackHandler()
    app = createApp({ config, core, sessions, pulse })
    gateway.answer('pulse.read_reply', (call) => {
      const reply = /<reply>\n([\s\S]*)\n<\/reply>/.exec(String(call.prompt))?.[1] ?? ''
      if (reply === 'normal') return { answers: [], followUp: 'O que faria a sua semana ser melhor?' }
      const numbers = [...reply.matchAll(/\d+/g)].map((match) => Number(match[0]))
      const text = reply.replace(/[\d,]+/g, '').trim() || null
      return {
        answers: [
          { key: 'wellbeing', value: numbers[0] ?? null, text: null },
          { key: 'workload', value: numbers[1] ?? null, text: null },
          { key: 'help', value: null, text },
        ],
        followUp: numbers.length < 2 ? 'E a carga de trabalho, de 1 a 5?' : null,
      }
    })
    gateway.answer('pulse.read_themes', {
      themes: [{ title: 'Prioridades', summary: 'Pedem prioridades claras.', tone: 'mixed', answers: 99 }],
    })
  })

  afterAll(async () => {
    pulse.service.stopTicker()
    await close()
  })

  it('offers the starter questions and lets only the people team create a survey', async () => {
    const model = await call(people.peopleTeam, 'GET', '/api/pulse/surveys/model?kind=pulse')
    expect(model.body).toMatchObject({ kind: 'pulse', minGroupSize: 5 })
    expect(model.body.questions).toHaveLength(3)
    const input = { kind: 'pulse', name: 'Pulso de março', opensOn: '2027-03-01', closesOn: '2027-03-10' }
    expect((await call(member(0), 'POST', '/api/pulse/surveys', input)).status).toBe(403)
    const small = await call(people.peopleTeam, 'POST', '/api/pulse/surveys', {
      ...input,
      teamIds: [teams.sales],
    })
    expect(small).toEqual({ status: 422, body: { error: 'audience_too_small' } })
    const tooMany = await call(people.peopleTeam, 'POST', '/api/pulse/surveys', {
      ...input,
      questions: starterQuestions.survey,
    })
    expect(tooMany.status).toBe(400)
    const created = await call(people.peopleTeam, 'POST', '/api/pulse/surveys', input)
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({ status: 'draft', canOpen: true, questionCount: 3 })
    surveyId = created.body.id
    const renamed = await call(people.admin, 'PUT', `/api/pulse/surveys/${surveyId}`, {
      ...input,
      name: 'Pulso de março, semana 1',
    })
    expect(renamed.body.name).toBe('Pulso de março, semana 1')
    expect(await call(people.manager, 'GET', '/api/pulse/surveys')).toMatchObject({ status: 200, body: [] })
  })

  it('proposes a survey only to the people team and falls back to the starter set when the agent fails', async () => {
    const body = { kind: 'survey', objective: 'Entender o fim de ano' }
    expect((await call(member(0), 'POST', '/api/pulse/proposals', body)).status).toBe(403)
    const proposal = await call(people.peopleTeam, 'POST', '/api/pulse/proposals', body)
    expect(proposal.status).toBe(200)
    expect(proposal.body).toMatchObject({
      kind: 'survey',
      kindReason: null,
      source: 'model',
      objective: 'Entender o fim de ano',
      teamIds: null,
      audienceReason: null,
      opensOn: '2027-03-02',
      closesOn: '2027-03-12',
      minGroupSize: 5,
    })
    const question = await call(people.peopleTeam, 'POST', '/api/pulse/proposals/question', {
      topic: 'Liderança',
    })
    expect(question).toEqual({ status: 503, body: { error: 'agent_unavailable' } })
    expect((await call(member(0), 'POST', '/api/pulse/proposals/question', { topic: 'Time' })).status).toBe(
      403,
    )
  })

  it('opens the survey and asks everyone present in Slack, once', async () => {
    const opened = await call(people.peopleTeam, 'POST', `/api/pulse/surveys/${surveyId}/open`)
    expect(opened.body).toMatchObject({
      status: 'open',
      counts: { invited: 13, waiting: 13 },
      plan: { toInvite: 13, reminders: [], reminded: 0, closingDay: '2027-03-11' },
    })
    const late = await call(people.peopleTeam, 'PUT', `/api/pulse/surveys/${surveyId}`, {
      kind: 'pulse',
      name: 'Outro nome',
      opensOn: '2027-03-01',
      closesOn: '2027-03-10',
    })
    expect(late).toEqual({ status: 409, body: { error: 'invalid_state' } })
    await pulse.service.tick()
    await pulse.service.tick()
    expect(sent).toHaveLength(13)
    const planned = await call(people.manager, 'GET', `/api/pulse/surveys/${surveyId}`)
    expect(planned.body.plan).toEqual({
      toInvite: 0,
      reminders: [{ on: '2027-03-04', count: 13 }],
      reminded: 0,
      closingDay: '2027-03-11',
    })
    expect(sentTo('bruna')[0]?.text).toContain(
      'Oi, Bruna! Começou uma pesquisa rápida *Pulso de março, semana 1*',
    )
    expect(sentTo('bruna')[0]?.text).toContain('nunca a resposta de alguém')
    expect(sentTo('bruna')[0]?.text).toContain('*3.* O que mais ajudaria você agora? _(resposta livre)_')
    expect(await handler.awaitingReply(await threadOf('bruna'))).toBe(true)
  })

  it('follows up on a vague answer, confirms what it understood and sends it without the name', async () => {
    const thread = await threadOf('bruna')
    const vague = await handler.reply(as(member(0)), thread, 'normal')
    expect(vague).toEqual({
      status: 'answering',
      messages: [{ text: 'O que faria a sua semana ser melhor?' }],
    })
    const wrong = await handler.reply(as(member(1)), thread, '5, 5')
    expect(wrong.messages[0]?.text).toBe('Esta conversa é com outra pessoa.')
    const answered = await handler.reply(as(member(0)), thread, '4, 2, prioridades mais claras')
    expect(answered.status).toBe('confirming')
    expect(answered.messages[0]?.text).toContain('*1.* Estou bem no trabalho nestas últimas semanas. → 4')
    expect(answered.messages[0]?.text).toContain('→ "prioridades mais claras"')
    const { rows: drafts } = await pool.query('SELECT draft FROM pulse_invites WHERE draft IS NOT NULL')
    expect(drafts).toHaveLength(1)
    expect(drafts[0]?.draft).toMatch(/^enx1\./)
    const chosen = await handler.choose(as(member(0)), thread, 'anonymous')
    expect(chosen.status).toBe('answered')
    expect(chosen.messages[0]?.text).toBe('Enviado sem o seu nome. Obrigado!')
    expect(chosen.replace?.text).not.toContain('Enviar')
    expect(await handler.awaitingReply(thread)).toBe(false)
    const again = await handler.reply(as(member(0)), thread, 'mais uma coisa')
    expect(again.messages[0]?.text).toBe('As suas respostas já foram enviadas. Obrigado!')
    const { rows } = await pool.query('SELECT * FROM pulse_answers')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ identified_person_id: null, team_id: teams.product })
    expect(rows[0]?.content).toMatch(/^enx1\./)
    expect(Object.keys(rows[0] ?? {}).sort()).toEqual(
      ['content', 'id', 'identified_person_id', 'survey_id', 'team_id'].sort(),
    )
    const { rows: invites } = await pool.query("SELECT draft FROM pulse_invites WHERE status = 'answered'")
    expect(invites).toEqual([{ draft: null }])
    const { rows: actions } = await pool.query(
      "SELECT input, output FROM agent_actions WHERE agent = 'pulse'",
    )
    expect(JSON.stringify(actions)).not.toContain('prioridades')
  })

  it('keeps the name only when the person chooses it', async () => {
    const thread = await threadOf('caio')
    await handler.reply(as(member(1)), thread, '5, 4, mais tempo com a liderança')
    const chosen = await handler.choose(as(member(1)), thread, 'identified')
    expect(chosen.messages[0]?.text).toContain('Enviado com o seu nome')
    const { rows } = await pool.query(
      'SELECT identified_person_id FROM pulse_answers WHERE identified_person_id IS NOT NULL',
    )
    expect(rows).toEqual([{ identified_person_id: member(1) }])
  })

  it('reminds who has not answered once, three days later', async () => {
    const thread = await threadOf('davi')
    expect(await handler.update(thread, 'asked')).toBeNull()
    clock = new Date('2027-03-04T12:00:00Z')
    expect(await handler.update(thread, 'asked')).toEqual({
      status: 'reminded',
      messages: [
        {
          text: 'Oi! A pesquisa fica aberta até 10/3. Se puder, responda aqui na conversa: leva poucos minutos.',
        },
      ],
    })
    expect(await handler.update(thread, 'reminded')).toBeNull()
    const detail = await call(people.peopleTeam, 'GET', `/api/pulse/surveys/${surveyId}`)
    expect(detail.body.plan).toMatchObject({ reminders: [], reminded: 11 })
  })

  it('shows results only for groups of five or more, to the people team and the leaders of the group', async () => {
    for (const [index, reply] of [
      [2, '3, 3, menos reuniões'],
      [3, '4, 4, mais foco'],
      [4, '2, 2, prioridades claras'],
      [5, '4, 3, menos reuniões'],
    ] as const) {
      const thread = await threadOf(productNames[index]?.toLowerCase() ?? '')
      await handler.reply(as(member(index)), thread, reply)
      await handler.choose(as(member(index)), thread, 'anonymous')
    }
    const marcos = await threadOf('marcos')
    await handler.reply(as(people.manager), marcos, '1')
    const salesThread = await threadOf('rui')
    await handler.reply(as(member(20)), salesThread, '5, 5, tudo certo')
    await handler.choose(as(member(20)), salesThread, 'anonymous')

    const results = await call(people.peopleTeam, 'GET', `/api/pulse/surveys/${surveyId}/results`)
    expect(results.status).toBe(200)
    expect(results.body.groups.map((group: { key: string }) => group.key)).toEqual(['company'])
    expect(results.body.hiddenGroups).toBe(2)
    expect(results.body.groups[0]).toMatchObject({ invited: 13, answered: 7, participation: 54 })
    expect(results.body.participation).toEqual([
      { key: 'company', team: null, invited: 13, answered: 7 },
      {
        key: teams.product,
        team: { id: teams.product, name: 'Produto', parentId: null },
        invited: 7,
        answered: 6,
      },
    ])
    expect(results.body.groups[0].questions[0]).toMatchObject({
      key: 'wellbeing',
      answered: 7,
      stats: { mean: 3.9, favorable: 71, unfavorable: 14 },
    })
    expect(results.body.identified).toEqual([
      {
        person: { id: member(1), name: 'Caio' },
        team: 'Produto',
        answers: [
          { key: 'wellbeing', value: 5, text: null },
          { key: 'workload', value: 4, text: null },
          { key: 'help', value: null, text: 'mais tempo com a liderança' },
        ],
      },
    ])
    const leader = await call(people.manager, 'GET', `/api/pulse/surveys/${surveyId}/results`)
    expect(leader.status).toBe(200)
    expect(leader.body.identified).toBeNull()
    expect(leader.body.hiddenGroups).toBe(1)
    expect(leader.body.participation.map((group: { key: string }) => group.key)).toEqual([
      'company',
      teams.product,
    ])
    const outsider = await call(member(0), 'GET', `/api/pulse/surveys/${surveyId}/results`)
    expect(outsider.status).toBe(403)
    expect((await call(people.admin, 'GET', `/api/pulse/surveys/${surveyId}/results`)).status).toBe(403)
    const { rows } = await pool.query(
      "SELECT viewer_id, subject_kind, allowed FROM read_audit WHERE field = 'pulse_answer' AND viewer_id IS NOT NULL",
    )
    expect(rows).toContainEqual({ viewer_id: people.peopleTeam, subject_kind: 'survey', allowed: true })
    expect(rows).toContainEqual({ viewer_id: member(0), subject_kind: 'survey', allowed: false })
  })

  it('shows a leader who is also in the people team only the groups they lead when asked for it', async () => {
    await sessions.grantRole(people.manager, 'people_team')
    try {
      const all = await call(people.manager, 'GET', `/api/pulse/surveys/${surveyId}/results`)
      expect(all.body.identified).not.toBeNull()
      const team = await call(people.manager, 'GET', `/api/pulse/surveys/${surveyId}/results?scope=team`)
      expect(team.status).toBe(200)
      expect(team.body.identified).toBeNull()
      expect(team.body.participation.map((group: { key: string }) => group.key)).toEqual([
        'company',
        teams.product,
      ])
      const list = await call(people.manager, 'GET', '/api/pulse/surveys?scope=team')
      expect(list.body.map((survey: { id: string }) => survey.id)).toEqual([surveyId])
      expect((await call(people.manager, 'GET', `/api/pulse/surveys/${surveyId}?scope=team`)).status).toBe(
        200,
      )
      expect(await call(people.peopleTeam, 'GET', '/api/pulse/surveys?scope=team')).toMatchObject({
        status: 200,
        body: [],
      })
      expect(
        (await call(people.peopleTeam, 'GET', `/api/pulse/surveys/${surveyId}/results?scope=team`)).status,
      ).toBe(403)
      expect((await call(people.manager, 'GET', '/api/pulse/surveys?scope=other')).status).toBe(400)
    } finally {
      await sessions.revokeRole(people.manager, 'people_team')
    }
  })

  it('closes the survey, sends what was half answered without the name and reads the themes per group', async () => {
    const closed = await call(people.peopleTeam, 'POST', `/api/pulse/surveys/${surveyId}/close`)
    expect(closed.body).toMatchObject({ status: 'closed', counts: { answered: 8, invited: 13 }, plan: null })
    expect(await handler.update(await threadOf('marcos'), 'answering')).toEqual({
      status: 'closed',
      messages: [
        { text: 'A pesquisa fechou. Enviei o que você já tinha respondido, sem o seu nome. Obrigado!' },
      ],
    })
    expect(await handler.update(await threadOf('davi'), 'reminded')).toEqual({
      status: 'closed',
      messages: [],
    })
    expect(await handler.awaitingReply(await threadOf('davi'))).toBe(false)
    const themesCall = gateway.calls.find((entry) => entry.feature === 'pulse.read_themes')
    expect(String(themesCall?.prompt)).toContain('menos reuniões')
    expect(String(themesCall?.prompt)).not.toContain('Bruna')
    expect(gateway.calls.filter((entry) => entry.feature === 'pulse.read_themes')).toHaveLength(1)
    expect(sentTo('lia').at(-1)?.text).toBe(
      `A pesquisa *Pulso de março, semana 1* fechou com 8 de 13 respostas. Os números e os temas estão em <${config.baseUrl}/climate/surveys/${surveyId}|Colmeia>.`,
    )
    const results = await call(people.peopleTeam, 'GET', `/api/pulse/surveys/${surveyId}/results`)
    expect(results.body.groups[0].themes).toMatchObject({
      answers: 7,
      items: [{ title: 'Prioridades', tone: 'mixed', answers: 7 }],
    })
    const { rows } = await pool.query('SELECT content FROM pulse_themes')
    expect(rows[0]?.content).toMatch(/^enx1\./)
  })
})
