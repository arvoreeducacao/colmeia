import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { AgentActionLog } from '../agents/actions.js'
import { SessionStore } from '../auth/sessions.js'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { SlackDoor } from '../slack/door.js'
import { SlackThreads } from '../slack/threads.js'
import type { SlackDirect, SlackMessage, SlackWebApi } from '../slack/web-api.js'
import { approvalText, type OpeningApprovalSlack } from './slack-approval.js'
import { createHarness, type Harness } from './test-harness.js'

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
      return { channel: `D-${user}`, ts }
    },
  }
  return { api, direct, posted, updated, directs }
}

const click = (ts: string, value: string) => ({
  type: 'interactive',
  payload: {
    type: 'block_actions',
    user: { id: 'U_PEOPLE' },
    channel: { id: 'D-U_PEOPLE' },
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
