import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AgentActionLog } from '../agents/actions.js'
import { SessionStore } from '../auth/sessions.js'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import type { PhoneNotice } from '../phone/notices.js'
import { SlackDoor } from '../slack/door.js'
import { SlackThreads } from '../slack/threads.js'
import type { SlackDirect, SlackMessage, SlackWebApi } from '../slack/web-api.js'
import { exampleDraft } from './fixtures.js'
import { approvalText, cardLines, type OpeningApprovalSlack } from './slack-approval.js'
import { createHarness, type Harness } from './test-harness.js'
import type { Opening } from './types.js'

function fakeSlack() {
  const posted: { channel: string; threadTs: string | null; message: SlackMessage }[] = []
  const updated: { channel: string; ts: string; message: SlackMessage }[] = []
  const directs: { user: string; message: SlackMessage; ts: string }[] = []
  const api: SlackWebApi = {
    async post(channel, threadTs, message) {
      posted.push({ channel, threadTs, message })
      return { ts: `9${posted.length}.000` }
    },
    async update(channel, ts, message) {
      updated.push({ channel, ts, message })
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
      return { channel: user.startsWith('C') ? user : `D-${user}`, ts }
    },
  }
  return { api, direct, posted, updated, directs }
}

const click = (ts: string, value: string, channel = 'D-U_PEOPLE') => ({
  type: 'interactive',
  payload: {
    type: 'block_actions',
    user: { id: 'U_PEOPLE' },
    channel: { id: channel },
    message: { ts },
    actions: [{ value }],
  },
})

const buttonsOf = (message: SlackMessage | undefined) =>
  (
    (message?.blocks ?? []).find((block) => block.type === 'actions') as {
      elements: { text: { text: string }; value: string }[]
    }
  ).elements

describe.skipIf(!testDatabaseUrl)('People approves an opening from Slack', () => {
  let h: Harness
  let slack: ReturnType<typeof fakeSlack>
  let door: SlackDoor
  let approval: OpeningApprovalSlack
  let openingId = ''
  const notices: PhoneNotice[] = []

  const draft = async () => {
    const requested = await h.call(people.manager, 'POST', '/requests', { text: 'Preciso de um SDR júnior.' })
    const id = requested.body.opening.id as string
    await h.call(people.manager, 'POST', `/openings/${id}/answers`, {
      answers: [{ questionId: 'onsite', answer: '3' }],
    })
    return id
  }

  beforeAll(async () => {
    h = await createHarness()
    slack = fakeSlack()
    const sessions = new SessionStore(h.pool)
    const threads = new SlackThreads(h.pool)
    approval = h.recruiting.approvalSlack({
      direct: slack.direct,
      threads,
      roles: sessions,
      baseUrl: 'https://people.example.com',
      phone: async (notice) => {
        notices.push(notice)
      },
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
    openingId = await draft()
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('sends each person of the People team one card with Aprovar and Pedir ajuste', async () => {
    expect(await approval.announce()).toBe(1)
    expect(await approval.announce()).toBe(0)
    const card = slack.directs[0]
    expect(card?.user).toBe('U_PEOPLE')
    expect(card?.message.text).toContain('o rascunho está pronto para você aprovar')
    expect(card?.message.text).toContain('*SDR Júnior*')
    expect(buttonsOf(card?.message).map((button) => button.text.text)).toEqual(['Aprovar', 'Pedir ajuste'])
    expect(notices).toEqual([
      {
        ref: `opening-approval:${openingId}:${people.peopleTeam}:0`,
        email: 'thaliny@example.com',
        path: '/decide',
      },
    ])
  })

  it('asks what to change, takes the next message as the reason and sends a new card for the new draft', async () => {
    const card = slack.directs[0]
    const changes = buttonsOf(card?.message)[1]?.value ?? ''
    await door.handle(click(card?.ts ?? '', changes))
    expect(slack.posted.at(-1)?.message.text).toBe(approvalText.askReason)
    await door.handle({
      type: 'events_api',
      payload: {
        event: {
          type: 'message',
          channel_type: 'im',
          channel: 'D-U_PEOPLE',
          user: 'U_PEOPLE',
          ts: '70.000',
          text: 'Deixe a faixa igual à da vaga anterior.',
        },
      },
    })
    expect(slack.posted.at(-1)?.message.text).toBe(approvalText.changesSent)
    const after = await h.call(people.peopleTeam, 'GET', `/openings/${openingId}/draft`)
    expect(after.body.opening.status).toBe('awaiting_approval')
  })

  it('opens the opening on Aprovar and replaces the card', async () => {
    expect(await approval.announce()).toBe(1)
    const card = slack.directs.at(-1)
    await door.handle(click(card?.ts ?? '', buttonsOf(card?.message)[0]?.value ?? ''))
    expect(slack.updated.at(-1)).toMatchObject({
      ts: card?.ts,
      message: { text: expect.stringContaining('Você aprovou') },
    })
    const opened = await h.call(people.peopleTeam, 'GET', `/openings/${openingId}/draft`)
    expect(opened.body.opening.status).toBe('open')
    await door.handle(click(card?.ts ?? '', buttonsOf(card?.message)[0]?.value ?? ''))
    expect(slack.posted.at(-1)?.message.text).not.toContain('Você aprovou')
  })
})

describe.skipIf(!testDatabaseUrl)('People approves an opening from a Slack channel', () => {
  let h: Harness
  let slack: ReturnType<typeof fakeSlack>
  let door: SlackDoor
  let approval: OpeningApprovalSlack
  let openingId = ''
  const channel = 'C0GENTE01'
  const notices: PhoneNotice[] = []

  const draft = async () => {
    const requested = await h.call(people.manager, 'POST', '/requests', { text: 'Preciso de um SDR júnior.' })
    const id = requested.body.opening.id as string
    await h.call(people.manager, 'POST', `/openings/${id}/answers`, {
      answers: [{ questionId: 'onsite', answer: '3' }],
    })
    return id
  }

  const threadMessage = (ts: string, text: string, user = 'U_PEOPLE') => ({
    type: 'events_api',
    payload: {
      event: { type: 'message', channel_type: 'channel', channel, user, ts, thread_ts: '50.000', text },
    },
  })

  beforeAll(async () => {
    h = await createHarness()
    slack = fakeSlack()
    const sessions = new SessionStore(h.pool)
    const threads = new SlackThreads(h.pool)
    approval = h.recruiting.approvalSlack({
      direct: slack.direct,
      threads,
      roles: sessions,
      baseUrl: 'https://people.example.com',
      phone: async (notice) => {
        notices.push(notice)
      },
    })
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
    openingId = await draft()
  }, 30_000)

  afterAll(async () => {
    await h.call(people.peopleTeam, 'PUT', '/settings/approval-delivery', { mode: 'direct', channel: null })
    await h.close()
  })

  it('keeps the cards in direct messages until People picks a channel, and only People changes it', async () => {
    const current = await h.call(people.peopleTeam, 'GET', '/settings/approval-delivery')
    expect(current.body.delivery).toEqual({ mode: 'direct', channel: null })
    expect((await h.call(people.manager, 'GET', '/settings/approval-delivery')).status).toBe(403)
    const missing = await h.call(people.peopleTeam, 'PUT', '/settings/approval-delivery', {
      mode: 'channel',
      channel: null,
    })
    expect(missing.status).toBe(400)
    const saved = await h.call(people.peopleTeam, 'PUT', '/settings/approval-delivery', {
      mode: 'channel',
      channel: { id: channel, name: 'gente' },
    })
    expect(saved.body.delivery).toEqual({ mode: 'channel', channel: { id: channel, name: 'gente' } })
  })

  it('posts one card in the channel and none in direct messages', async () => {
    expect(await approval.announce()).toBe(1)
    expect(await approval.announce()).toBe(0)
    expect(slack.directs).toHaveLength(1)
    const card = slack.directs[0]
    expect(card?.user).toBe(channel)
    expect(card?.message.text).toContain('pronto para o time de Gente aprovar')
    expect(notices).toEqual([])
    expect(JSON.stringify(card?.message.blocks)).toContain('Quem for cuidar da vaga avisa aqui na conversa.')
  })

  it('ignores chat in the thread and takes the reason only from who asked for changes', async () => {
    const card = slack.directs[0]
    await door.handle(threadMessage('51.000', 'Eu pego essa vaga.'))
    expect(slack.posted).toHaveLength(0)
    await door.handle(click(card?.ts ?? '', buttonsOf(card?.message)[1]?.value ?? '', channel))
    expect(slack.posted.at(-1)).toMatchObject({ channel, threadTs: card?.ts })
    expect(slack.posted.at(-1)?.message.text).toContain('escreva aqui na conversa')
    await door.handle(threadMessage('52.000', 'Deixe a faixa igual à da vaga anterior.'))
    expect(slack.updated.at(-1)).toMatchObject({
      channel,
      ts: card?.ts,
      message: { text: expect.stringContaining('pediu ajuste') },
    })
    const after = await h.call(people.peopleTeam, 'GET', `/openings/${openingId}/draft`)
    expect(after.body.opening.status).toBe('awaiting_approval')
  })

  it('updates the channel card when the opening is approved on the site', async () => {
    expect(await approval.announce()).toBe(1)
    const card = slack.directs.at(-1)
    expect(card?.user).toBe(channel)
    await h.call(people.peopleTeam, 'POST', `/openings/${openingId}/decision`, { decision: 'approve' })
    await door.notify()
    expect(slack.updated.at(-1)).toMatchObject({
      channel,
      ts: card?.ts,
      message: { text: expect.stringContaining('Aprovada na Colmeia') },
    })
  })
})

describe('approval card lines', () => {
  const opening = (draft: Partial<typeof exampleDraft> | null) =>
    ({ teamName: 'Comercial', draft: draft ? { ...exampleDraft, ...draft } : null }) as unknown as Opening

  it('shows area, openings, level, pay, place, urgency, affirmative and notes in compact lines', () => {
    const lines = cardLines(
      opening({
        headcount: 2,
        level: 'Júnior',
        pay: { min: 3000, max: 4000, commission: true },
        workplace: { mode: 'hybrid', city: 'São Paulo', onsiteDays: 2 },
        urgency: 'Nível 1: aprovar em até 30 dias, prioridade',
        affirmative: true,
        affirmativeGroup: 'pessoas negras',
        notes: 'Substitui uma pessoa que sai em março.',
      }),
    )
    expect(lines).toEqual([
      'Área: Comercial · 2 vagas · Nível: Júnior',
      'Faixa: R$ 3.000 a R$ 4.000 mais comissão · Onde: híbrido em São Paulo',
      'Urgência: Nível 1: aprovar em até 30 dias, prioridade',
      'Vaga afirmativa: sim, pessoas negras',
      'Observações: Substitui uma pessoa que sai em março.',
    ])
  })

  it('leaves out what the request did not say and escapes the text', () => {
    const lines = cardLines(
      opening({ headcount: 1, level: null, affirmative: null, urgency: null, notes: '<b>x</b>' }),
    )
    expect(lines[0]).toBe('Área: Comercial · 1 vaga')
    expect(lines.some((line) => line.startsWith('Urgência'))).toBe(false)
    expect(lines.some((line) => line.startsWith('Vaga afirmativa'))).toBe(false)
    expect(lines.at(-1)).toBe('Observações: &lt;b&gt;x&lt;/b&gt;')
    expect(cardLines(opening({ affirmative: false }))).toContain('Vaga afirmativa: não')
  })
})
