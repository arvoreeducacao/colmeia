import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AgentActionLog } from '../agents/actions.js'
import { SessionStore } from '../auth/sessions.js'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { createHarness, type Harness } from '../recruiting/test-harness.js'
import { SlackDoor } from './door.js'
import { SlackThreads } from './threads.js'
import type { SlackMessage, SlackWebApi } from './web-api.js'

type Posted = { channel: string; threadTs: string | null; message: SlackMessage }

function fakeSlack(emails: Record<string, string>) {
  const posted: Posted[] = []
  const updated: { channel: string; ts: string; message: SlackMessage }[] = []
  const api: SlackWebApi = {
    async post(channel, threadTs, message) {
      posted.push({ channel, threadTs, message })
      return { ts: `9${posted.length}.000` }
    },
    async update(channel, ts, message) {
      updated.push({ channel, ts, message })
    },
    async userEmail(userId) {
      return emails[userId] ?? null
    },
  }
  return { api, posted, updated }
}

const dm = (user: string, ts: string, text: string, extra: Record<string, unknown> = {}) => ({
  type: 'events_api',
  payload: { event: { type: 'message', channel_type: 'im', channel: `D-${user}`, user, ts, text, ...extra } },
})

const click = (
  user: string,
  ts: string,
  value: string,
  channel = 'D-U_LEAD',
  threadTs: string | null = '100.000',
) => ({
  type: 'interactive',
  payload: {
    type: 'block_actions',
    user: { id: user },
    channel: { id: channel },
    message: { ts, ...(threadTs ? { thread_ts: threadTs } : {}) },
    actions: [{ value }],
  },
})

describe.skipIf(!testDatabaseUrl)('asking for an opening in Slack', () => {
  let h: Harness
  let slack: ReturnType<typeof fakeSlack>
  let door: SlackDoor
  let openingId: string

  const lastText = () => slack.posted.at(-1)?.message.text ?? ''

  beforeAll(async () => {
    h = await createHarness()
    h.gateway.answer('slack.request_kind', (call: { prompt: string }) => ({
      kind: /SDR|vaga|analista/i.test(call.prompt) ? 'opening' : 'time_off',
    }))
    slack = fakeSlack({
      U_LEAD: 'otavio@example.com',
      U_ANALYST: 'davi@example.com',
      U_PEOPLE: 'thaliny@example.com',
      U_NEW: 'nobody@example.com',
    })
    const sessions = new SessionStore(h.pool)
    const byEmail = new Map([
      ['otavio@example.com', people.manager],
      ['davi@example.com', people.analyst],
      ['thaliny@example.com', people.peopleTeam],
    ])
    door = new SlackDoor({
      api: slack.api,
      threads: new SlackThreads(h.pool),
      gateway: h.gateway,
      actions: new AgentActionLog(h.pool),
      viewerByEmail: async (email) => {
        const id = byEmail.get(email)
        return id ? sessions.viewerOf(id) : undefined
      },
      handlers: [h.recruiting.slackHandler('https://people.example.com/')],
      signInUrl: 'https://people.example.com',
    })
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('turns a leader request into an opening and asks what is missing with buttons, where the person wrote', async () => {
    await door.handle(dm('U_LEAD', '100.000', 'Preciso de um SDR júnior para janeiro'))
    const asked = slack.posted.at(-1)
    expect(asked?.threadTs).toBeNull()
    expect(asked?.message.text).toContain('Quantos dias no escritório?')
    const buttons = (asked?.message.blocks ?? []).find((b) => b.type === 'actions') as {
      elements: { text: { text: string }; value: string }[]
    }
    expect(buttons.elements.map((e) => e.text.text)).toEqual(['2', '3', '5'])
    const value = JSON.parse(buttons.elements[1]?.value ?? '{}')
    openingId = value.ref.replace('opening:', '')
    const opening = await h.call(people.manager, 'GET', `/openings/${openingId}/draft`)
    expect(opening.body.opening).toMatchObject({
      status: 'intake',
      requestText: 'Preciso de um SDR júnior para janeiro',
    })
  })

  it('takes the click as the answer, drafts the opening and sends it to the people team', async () => {
    const buttons = (slack.posted.at(-1)?.message.blocks ?? []).find((b) => b.type === 'actions') as {
      elements: { value: string }[]
    }
    await door.handle(click('U_ANALYST', '91.000', buttons.elements[1]?.value ?? ''))
    expect(lastText()).toBe('Só quem pediu a vaga, a liderança dela ou o time de Gente responde por aqui.')
    await door.handle(click('U_LEAD', '91.000', buttons.elements[1]?.value ?? ''))
    expect(slack.updated.at(-1)).toMatchObject({
      ts: '91.000',
      message: { text: '*Quantos dias no escritório?*\n3' },
    })
    expect(lastText()).toBe(
      [
        'Rascunho pronto: *SDR Júnior*',
        'Faixa: R$ 2.000 a R$ 2.600 mais comissão',
        'Onde: híbrido em Rio de Janeiro',
        'Foi para o time de Gente aprovar. Aviso aqui quando abrir. <https://people.example.com/openings/' +
          `${openingId}|Ver a vaga na Colmeia>`,
      ].join('\n'),
    )
    const draft = await h.call(people.peopleTeam, 'GET', `/openings/${openingId}/draft`)
    expect(draft.body.opening.status).toBe('awaiting_approval')
    expect(await door.notify()).toBe(0)
  })

  it('tells the conversation once when the people team opens it, and a reply in the thread gets the answer there', async () => {
    await h.call(people.peopleTeam, 'POST', `/openings/${openingId}/decision`, { decision: 'approve' })
    expect(await door.notify()).toBe(1)
    expect(lastText()).toContain('A vaga *SDR Júnior* está aberta. A IA começou a triagem.')
    expect(slack.posted.at(-1)?.threadTs).toBeNull()
    expect(await door.notify()).toBe(0)
    await door.handle(
      dm('U_LEAD', '120.000', 'Prefira quem já vendeu para escolas', { thread_ts: '100.000' }),
    )
    expect(lastText()).toBe('Anotou para a triagem: vale a partir da próxima candidatura triada.')
    expect(slack.posted.at(-1)?.threadTs).toBe('100.000')
    const lessons = await h.pool.query('SELECT step, lesson FROM flow_lessons WHERE scope_ref = $1', [
      `opening:${openingId}`,
    ])
    expect(lessons.rows).toEqual([{ step: 'screening', lesson: 'Prefira quem já vendeu para escolas' }])
    const page = await h.call(people.manager, 'GET', `/openings/${openingId}`)
    expect(page.body.requests).toMatchObject([
      { text: 'Prefira quem já vendeu para escolas', status: 'answered', author: { name: 'Otavio' } },
    ])
  })

  it('answers a plain direct message out of the thread, where the person wrote', async () => {
    await door.handle(dm('U_LEAD', '200.000', 'Abre uma vaga de analista de dados'))
    expect(lastText()).toContain('Quantos dias no escritório?')
    await door.handle(dm('U_LEAD', '201.000', '5 dias'))
    expect(slack.posted.at(-2)?.message.text).toBe('*Quantos dias no escritório?*\n5 dias')
    expect(slack.posted.at(-1)?.threadTs).toBeNull()
    expect(lastText()).toContain('Rascunho pronto')
  })

  it('takes a click on a message out of the thread and answers out of the thread', async () => {
    await door.handle(dm('U_LEAD', '210.000', 'Abre uma vaga de analista de BI'))
    const buttons = (slack.posted.at(-1)?.message.blocks ?? []).find((b) => b.type === 'actions') as {
      elements: { value: string }[]
    }
    const value = buttons.elements[0]?.value ?? ''
    const before = slack.posted.length
    await door.handle(click('U_LEAD', '92.000', value, 'D-U_LEAD', null))
    expect(slack.posted.length).toBeGreaterThan(before)
    expect(slack.posted.at(-1)?.threadTs).toBeNull()
    expect(lastText()).toContain('Rascunho pronto')
  })

  it('answers inside the thread when the person writes there, even on another message', async () => {
    await door.handle(dm('U_LEAD', '220.000', 'Abre uma vaga de analista financeiro'))
    await door.handle(dm('U_LEAD', '221.000', '3 dias', { thread_ts: '95.000' }))
    expect(slack.posted.at(-1)?.threadTs).toBe('95.000')
    expect(lastText()).toContain('Rascunho pronto')
  })

  it('answers who cannot ask, other kinds of request and people it does not know', async () => {
    await door.handle(dm('U_ANALYST', '300.000', 'Preciso de um SDR para o meu time'))
    expect(lastText()).toBe(
      'Quem pede vaga é a liderança do time ou o time de Gente. Se você precisa de alguém no seu time, fale com a sua liderança.',
    )
    await door.handle(dm('U_ANALYST', '301.000', 'Quero tirar férias em janeiro'))
    expect(lastText()).toBe(
      'Por aqui eu abro vagas. Para férias e folgas, fale com o time de Gente por enquanto.',
    )
    await door.handle(dm('U_NEW', '302.000', 'Preciso de um SDR'))
    expect(lastText()).toContain('Ainda não sei quem você é na Colmeia')
    const before = slack.posted.length
    await door.handle(dm('U_LEAD', '303.000', 'oi', { bot_id: 'B1' }))
    await door.handle(dm('U_LEAD', '304.000', 'oi', { subtype: 'message_changed' }))
    expect(slack.posted.length).toBe(before)
  })
})
