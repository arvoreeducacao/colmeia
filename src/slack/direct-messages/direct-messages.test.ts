import { describe, expect, it, vi } from 'vitest'
import type { AgentAction } from '../../agents/actions.js'
import { createDirectReader, type DirectChannel, type DirectMessage, type DirectReader } from './client.js'
import {
  type DirectDay,
  DirectMessages,
  type DirectMessagesDeps,
  type DirectMessagesRun,
  dayWindow,
} from './index.js'

const NOW = new Date('2026-12-18T12:00:00Z')
const at = (time: string) => String(Date.parse(`2026-12-17T${time}Z`) / 1000)

const dayOf = (runs: DirectMessagesRun[], day: string) => runs.find((run) => run.day === day)

const statuses = (runs: DirectMessagesRun[]) => runs.map((run) => run.status)

const people = {
  U1: { personId: 'p1', email: 'ana@example.com', leaderId: null },
  U2: { personId: 'p2', email: 'bruno@example.com', leaderId: 'p1' },
  U3: { personId: 'p3', email: 'carla@example.com', leaderId: 'p1' },
  U9: { personId: 'p9', email: 'outsider@example.com', leaderId: null },
}

type Setup = {
  connected?: (keyof typeof people)[]
  channels?: Record<string, DirectChannel[]>
  members?: Record<string, string[]>
  messages?: Record<string, DirectMessage[]>
  failMessages?: boolean
  badToken?: string[]
  now?: Date
  onDay?: (day: DirectDay) => Promise<void>
}

function setup(options: Setup = {}) {
  const connected = options.connected ?? ['U1', 'U2', 'U3']
  const records: AgentAction[] = []
  const reads: string[] = []
  const attempts: string[] = []
  const contacts: unknown[] = []
  let clock = options.now ?? NOW
  const reader: DirectReader = {
    async whoami(token) {
      return options.badToken?.includes(token) ? null : token.replace('xoxp-', '')
    },
    async channels(token) {
      return options.channels?.[token.replace('xoxp-', '')] ?? []
    },
    async members(_token, channel) {
      return options.members?.[channel] ?? []
    },
    async messages(_token, channel, from, until) {
      attempts.push(channel)
      if (options.failMessages) throw new Error('slack is down')
      const found = (options.messages?.[channel] ?? []).filter((message) => {
        const at = Number(message.ts) * 1000
        return at >= from && at < until
      })
      const context = (options.messages?.[channel] ?? []).filter((message) => message.earlier)
      const result = found.length > 0 ? [...context, ...found] : []
      if (result.length > 0) reads.push(channel)
      return result
    },
  }
  const deps: DirectMessagesDeps = {
    connections: {
      async listConnected() {
        return connected.map((id) => ({
          personId: people[id].personId,
          slackUserId: id,
          token: `xoxp-${id}`,
        }))
      },
    },
    people: {
      async getPerson(id) {
        const entry = Object.values(people).find((item) => item.personId === id)
        return entry ? { workEmail: entry.email, status: 'active', leaderId: entry.leaderId } : undefined
      },
    },
    contacts: {
      async ingest(raw) {
        contacts.push(raw)
      },
    },
    actions: {
      async list(subjectRef) {
        return records.filter((record) => record.subjectRef === subjectRef)
      },
      async record(entry) {
        records.push({ ...entry, id: String(records.length), occurredAt: clock.toISOString() })
      },
      async done(agents, since) {
        return records.filter(
          (record) => agents.includes(record.agent) && !record.error && record.occurredAt >= since,
        )
      },
    },
    reader,
    onDay: options.onDay,
    timeZone: 'America/Sao_Paulo',
    now: () => clock,
  }
  return {
    service: new DirectMessages(deps),
    records,
    reads,
    attempts,
    contacts,
    advance(to: Date) {
      clock = to
    },
  }
}

const earlierRead = (h: ReturnType<typeof setup>, day: string) =>
  h.records.push({
    id: `earlier-${day}`,
    agent: 'slack_direct_conduct',
    action: 'read_day',
    subjectRef: `slack_direct_day:${day}`,
    input: { day },
    output: { conversations: 1, read: 1, failed: 0 },
    error: null,
    occurredAt: NOW.toISOString(),
  })

const oneOnOne = {
  channels: {
    U1: [{ id: 'D1', kind: 'im' as const, user: 'U2' }],
    U2: [{ id: 'D1', kind: 'im' as const, user: 'U1' }],
  },
  messages: {
    D1: [
      { ts: `${at('12:00:05')}`, user: 'U1', text: 'bom dia' },
      { ts: `${at('15:30:10')}`, user: 'U2', text: 'you are useless, <@U1>' },
    ],
  },
}

describe('the window of a local day', () => {
  it('runs from local midnight to the next local midnight', () => {
    const window = dayWindow('2026-12-17', 'America/Sao_Paulo')
    expect(new Date(window.from).toISOString()).toBe('2026-12-17T03:00:00.000Z')
    expect(new Date(window.until).toISOString()).toBe('2026-12-18T03:00:00.000Z')
  })

  it('follows a zone ahead of UTC', () => {
    const window = dayWindow('2026-12-17', 'Asia/Tokyo')
    expect(new Date(window.from).toISOString()).toBe('2026-12-16T15:00:00.000Z')
  })
})

describe('a direct conversation between a leader and their person', () => {
  it('counts as a chat contact on the day both wrote, with the lines of that day for the feedback reading', async () => {
    const h = setup(oneOnOne)
    await h.service.runOnce()
    expect(h.contacts).toEqual([
      {
        source: 'slack_dm',
        externalId: 'D1:2026-12-17',
        channel: 'chat',
        startedAt: new Date(Number(at('15:30:10')) * 1000).toISOString(),
        participants: ['ana@example.com', 'bruno@example.com'],
        transcript: expect.stringMatching(/ana@example\.com: .+\n.*bruno@example\.com: /),
      },
    ])
    expect((h.contacts[0] as { transcript: string }).transcript).not.toContain('[earlier day]')
  })

  it('does not count a day only one of them wrote', async () => {
    const h = setup({ ...oneOnOne, messages: { D1: [{ ts: at('12:00:05'), user: 'U1', text: 'bom dia' }] } })
    await h.service.runOnce()
    expect(h.contacts).toEqual([])
  })

  it('does not count two peers', async () => {
    const h = setup({
      channels: {
        U2: [{ id: 'D2', kind: 'im', user: 'U3' }],
        U3: [{ id: 'D2', kind: 'im', user: 'U2' }],
      },
      messages: {
        D2: [
          { ts: at('12:00:05'), user: 'U2', text: 'oi' },
          { ts: at('12:01:05'), user: 'U3', text: 'oi' },
        ],
      },
    })
    await h.service.runOnce()
    expect(h.reads).toEqual(['D2'])
    expect(h.contacts).toEqual([])
  })
})

describe('handing the day read to the climate', () => {
  const group = {
    channels: {
      U1: [
        { id: 'D1', kind: 'im' as const, user: 'U2' },
        { id: 'G2', kind: 'mpim' as const, user: null },
      ],
      U2: [{ id: 'D1', kind: 'im' as const, user: 'U1' }],
    },
    members: { G2: ['U1', 'U2', 'U9'] },
    messages: {
      D1: [
        { ts: at('08:00:00'), user: 'U1', text: 'olá &amp; bom dia', earlier: true },
        { ts: at('12:00:05'), user: 'U1', text: 'semana &amp; puxada' },
        { ts: at('15:30:10'), user: 'U2', text: 'muito' },
      ],
      G2: [{ ts: at('14:00:00'), user: 'U9', text: 'de quem não conectou' }],
    },
  }

  it('hands over only what connected people wrote that day in conversations everyone connected, without reading again', async () => {
    const days: DirectDay[] = []
    const h = setup({
      ...group,
      onDay: async (day) => {
        days.push({ day: day.day, conversations: [...day.conversations], lines: [...day.lines] })
      },
    })
    await h.service.runOnce()
    const read = days.find((day) => day.day === '2026-12-17')
    expect(read?.conversations).toEqual([{ id: 'D1', participants: ['U1', 'U2'] }])
    expect(read?.lines).toEqual([
      { conversation: 'D1', user: 'U1', text: 'semana & puxada', ts: at('12:00:05') },
      { conversation: 'D1', user: 'U2', text: 'muito', ts: at('15:30:10') },
    ])
    expect(h.attempts.filter((channel) => channel === 'D1')).toHaveLength(7)
    expect(h.attempts).not.toContain('G2')
    await h.service.runOnce()
    expect(days.filter((day) => day.day === '2026-12-17')).toHaveLength(1)
  })

  it('hands nothing over for a day that failed, and a failing hook does not fail the day', async () => {
    const failed: DirectDay[] = []
    const h = setup({ ...group, failMessages: true, onDay: async (day) => void failed.push(day) })
    await h.service.runOnce()
    expect(failed).toEqual([])
    const broken = setup({
      ...group,
      onDay: async () => {
        throw new Error('climate is down')
      },
    })
    expect(dayOf(await broken.service.runOnce(), '2026-12-17')).toMatchObject({ status: 'read' })
  })
})

describe('reading direct messages', () => {
  it('reads a one-to-one between two connected people and records the day with counts only', async () => {
    const h = setup(oneOnOne)
    expect(dayOf(await h.service.runOnce(), '2026-12-17')).toEqual({
      status: 'read',
      day: '2026-12-17',
      conversations: 1,
      read: 1,
      failed: 0,
    })
    expect(h.reads).toEqual(['D1'])
    expect(h.records.at(-1)).toMatchObject({
      agent: 'slack_direct_messages',
      action: 'read_day',
      subjectRef: 'slack_direct_day:2026-12-17',
      output: { conversations: 1, read: 1, failed: 0 },
      error: null,
    })
  })

  it('does not read the same day twice', async () => {
    const h = setup(oneOnOne)
    await h.service.runOnce()
    expect(new Set(statuses(await h.service.runOnce()))).toEqual(new Set(['already_read']))
    expect(h.reads).toHaveLength(1)
    expect(h.contacts).toHaveLength(1)
  })

  it('does not read again a day recorded under the earlier name of the pass', async () => {
    const h = setup(oneOnOne)
    for (let day = 11; day <= 17; day++) earlierRead(h, `2026-12-${day}`)
    expect(new Set(statuses(await h.service.runOnce()))).toEqual(new Set(['already_read']))
    expect(h.attempts).toEqual([])
  })

  it('reads a group conversation only when every member is connected', async () => {
    const group = {
      channels: {
        U1: [
          { id: 'G1', kind: 'mpim' as const, user: null },
          { id: 'G2', kind: 'mpim' as const, user: null },
        ],
      },
      members: { G1: ['U1', 'U2', 'U3'], G2: ['U1', 'U2', 'U9'] },
      messages: {
        G1: [{ ts: at('14:00:00'), user: 'U3', text: 'hello' }],
        G2: [{ ts: at('14:00:00'), user: 'U9', text: 'hello' }],
      },
    }
    const h = setup(group)
    await h.service.runOnce()
    expect(h.reads).toEqual(['G1'])
  })

  it('does not read a one-to-one with someone who is not connected, nor a note to self', async () => {
    const h = setup({
      channels: {
        U1: [
          { id: 'D1', kind: 'im', user: 'U9' },
          { id: 'D2', kind: 'im', user: 'U1' },
        ],
      },
      messages: { D1: [{ ts: at('14:00:00'), user: 'U1', text: 'hi' }] },
    })
    const run = dayOf(await h.service.runOnce(), '2026-12-17')
    expect(run).toMatchObject({ conversations: 0 })
    expect(h.reads).toEqual([])
  })

  it('leaves a conversation out as soon as one member is no longer connected', async () => {
    const h = setup({ ...oneOnOne, connected: ['U1'] })
    await h.service.runOnce()
    expect(h.reads).toEqual([])
  })

  it('leaves out a person whose token no longer belongs to them', async () => {
    const h = setup({ ...oneOnOne, badToken: ['xoxp-U2'] })
    await h.service.runOnce()
    expect(h.reads).toEqual([])
  })

  it('keeps no message text and no names in the record of the day', async () => {
    const h = setup(oneOnOne)
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await h.service.runOnce()
    errors.mockRestore()
    const kept = JSON.stringify(h.records)
    expect(kept).not.toContain('useless')
    expect(kept).not.toContain('example.com')
    expect(kept).not.toContain('D1')
  })

  it('tries a day again after a failure and gives up after three failed runs', async () => {
    const h = setup({ ...oneOnOne, failMessages: true })
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    for (let run = 0; run < 3; run++)
      expect(new Set(statuses(await h.service.runOnce()))).toEqual(new Set(['failed']))
    expect(new Set(statuses(await h.service.runOnce()))).toEqual(new Set(['gave_up']))
    expect(errors.mock.calls.flat().join(' ')).not.toContain('example.com')
    errors.mockRestore()
    expect(h.attempts).toHaveLength(21)
  })

  it('reads a day that had no run on the following run, oldest first', async () => {
    const h = setup({ ...oneOnOne, now: new Date('2026-12-19T12:00:00Z') })
    const lastWeek = await h.service.runOnce()
    expect(lastWeek.map((run) => run.day)).toEqual([
      '2026-12-12',
      '2026-12-13',
      '2026-12-14',
      '2026-12-15',
      '2026-12-16',
      '2026-12-17',
      '2026-12-18',
    ])
    expect(statuses(lastWeek).every((status) => status === 'read')).toBe(true)
    expect(h.reads).toEqual(['D1'])
    h.advance(new Date('2026-12-21T12:00:00Z'))
    const catchUp = await h.service.runOnce()
    expect(catchUp.filter((run) => run.status === 'read').map((run) => run.day)).toEqual([
      '2026-12-19',
      '2026-12-20',
    ])
    expect(h.attempts.slice(-2)).toEqual(['D1', 'D1'])
  })

  it('records a failure for a day that left the window without a read', async () => {
    const h = setup({ ...oneOnOne, now: new Date('2026-12-18T12:00:00Z') })
    await h.service.runOnce()
    h.advance(new Date('2026-12-30T12:00:00Z'))
    const runs = await h.service.runOnce()
    expect(dayOf(runs, '2026-12-22')).toMatchObject({ status: 'missed' })
    const missed = h.records.filter((record) => record.error?.includes('left the catch-up window'))
    expect(missed.map((record) => record.subjectRef)).toEqual(['slack_direct_day:2026-12-22'])
    expect(JSON.stringify(missed)).not.toContain('example.com')
    await h.service.runOnce()
    expect(h.records.filter((record) => record.error?.includes('left the catch-up window'))).toHaveLength(1)
  })

  it('does not flag a missed day before the first read ever made', async () => {
    const h = setup(oneOnOne)
    const runs = await h.service.runOnce()
    expect(statuses(runs)).not.toContain('missed')
  })

  it('flags a missed day when the only earlier reads carry the earlier name of the pass', async () => {
    const h = setup({ ...oneOnOne, now: new Date('2026-12-30T12:00:00Z') })
    earlierRead(h, '2026-12-17')
    expect(dayOf(await h.service.runOnce(), '2026-12-22')).toMatchObject({ status: 'missed' })
  })

  it('sends a reply of the day to the feedback reading without the parent from an earlier day', async () => {
    const parent = {
      ts: String(Number(at('14:00:00')) - 2 * 86400),
      user: 'U1',
      text: 'old topic',
      earlier: true,
    }
    const h = setup({
      channels: { U1: [{ id: 'D1', kind: 'im', user: 'U2' }] },
      messages: {
        D1: [
          parent,
          { ts: at('15:00:00'), user: 'U2', text: 'new answer' },
          { ts: at('15:01:00'), user: 'U1', text: 'thanks <@U2>' },
        ],
      },
    })
    await h.service.runOnce()
    expect(h.contacts).toEqual([
      expect.objectContaining({
        transcript: '12:00 bruno@example.com: new answer\n12:01 ana@example.com: thanks @bruno@example.com',
      }),
    ])
  })
})

describe('the Slack reader', () => {
  const reply = (body: unknown, init: ResponseInit = {}) => new Response(JSON.stringify(body), init)

  it('waits for Retry-After on a 429 and goes on', async () => {
    const answers = [
      reply({ ok: false }, { status: 429, headers: { 'retry-after': '7' } }),
      reply({ ok: true, channels: [{ id: 'D1', is_im: true, user: 'U2' }] }),
    ]
    const sleeps: number[] = []
    const reader = createDirectReader({
      fetch: (async () => answers.shift()) as unknown as typeof fetch,
      sleep: async (ms) => {
        sleeps.push(ms)
      },
    })
    expect(await reader.channels('xoxp-1')).toEqual([{ id: 'D1', kind: 'im', user: 'U2' }])
    expect(sleeps).toEqual([7000])
  })

  it('follows the cursor, skips archived-user conversations and asks only for direct types', async () => {
    const bodies: string[] = []
    const answers = [
      reply({
        ok: true,
        channels: [{ id: 'D1', is_im: true, user: 'U2' }],
        response_metadata: { next_cursor: 'next' },
      }),
      reply({
        ok: true,
        channels: [
          { id: 'G1', is_mpim: true },
          { id: 'D2', is_im: true, user: 'U3', is_user_deleted: true },
        ],
        response_metadata: { next_cursor: '' },
      }),
    ]
    const reader = createDirectReader({
      fetch: (async (_url: string, init: RequestInit) => {
        bodies.push(String(init.body))
        return answers.shift()
      }) as unknown as typeof fetch,
    })
    const channels = await reader.channels('xoxp-1')
    expect(channels.map((channel) => channel.id)).toEqual(['D1', 'G1'])
    expect(bodies[0]).toContain('types=im%2Cmpim')
    expect(bodies[1]).toContain('cursor=next')
  })

  it('keeps ordinary messages inside the window, with thread replies', async () => {
    const inside = at('15:00:00')
    const reply2 = at('15:05:00')
    const answers = [
      reply({
        ok: true,
        messages: [
          { ts: inside, user: 'U1', text: 'thread', thread_ts: inside, reply_count: 1, latest_reply: reply2 },
          { ts: at('15:01:00'), user: 'U1', text: 'joined', subtype: 'channel_join' },
          { ts: at('15:02:00'), text: 'bot talking' },
          { ts: '1000000000.000100', user: 'U1', text: 'too old' },
        ],
      }),
      reply({
        ok: true,
        messages: [
          { ts: inside, user: 'U1', text: 'thread', thread_ts: inside },
          { ts: reply2, user: 'U2', text: 'answer', thread_ts: inside },
        ],
      }),
    ]
    const reader = createDirectReader({ fetch: (async () => answers.shift()) as unknown as typeof fetch })
    const window = dayWindow('2026-12-17', 'America/Sao_Paulo')
    const messages = await reader.messages('xoxp-1', 'D1', window.from, window.until)
    expect(messages.map((message) => message.text)).toEqual(['thread', 'answer'])
    expect(messages.some((message) => message.earlier)).toBe(false)
  })

  it('brings a thread parent from an earlier day as context when a reply falls inside the day', async () => {
    const parentTs = String(Number(at('14:00:00')) - 2 * 86400)
    const staleTs = String(Number(at('14:00:00')) - 3 * 86400)
    const answer = at('15:00:00')
    const calls: string[] = []
    const answers = [
      reply({
        ok: true,
        messages: [
          {
            ts: staleTs,
            user: 'U1',
            text: 'quiet',
            thread_ts: staleTs,
            reply_count: 2,
            latest_reply: staleTs,
          },
          {
            ts: parentTs,
            user: 'U1',
            text: 'old topic',
            thread_ts: parentTs,
            reply_count: 1,
            latest_reply: answer,
          },
        ],
      }),
      reply({
        ok: true,
        messages: [
          { ts: parentTs, user: 'U1', text: 'old topic', thread_ts: parentTs },
          { ts: answer, user: 'U2', text: 'answer', thread_ts: parentTs },
        ],
        response_metadata: { next_cursor: 'more' },
      }),
      reply({ ok: true, messages: [] }),
    ]
    const reader = createDirectReader({
      fetch: (async (url: string, init: RequestInit) => {
        calls.push(`${url.split('/').pop()} ${String(init.body)}`)
        return answers.shift()
      }) as unknown as typeof fetch,
    })
    const window = dayWindow('2026-12-17', 'America/Sao_Paulo')
    const messages = await reader.messages('xoxp-1', 'D1', window.from, window.until)
    expect(messages).toEqual([
      { ts: parentTs, user: 'U1', text: 'old topic', earlier: true },
      { ts: answer, user: 'U2', text: 'answer', earlier: false },
    ])
    expect(calls).toHaveLength(3)
    expect(calls.filter((call) => call.startsWith('conversations.replies'))).toHaveLength(2)
    const oldest = Number(new URLSearchParams(calls[0]?.split(' ')[1]).get('oldest'))
    expect(oldest * 1000).toBe(window.from - 7 * 24 * 60 * 60 * 1000)
  })

  it('treats a revoked token as no owner', async () => {
    const reader = createDirectReader({
      fetch: (async () => reply({ ok: false, error: 'token_revoked' })) as unknown as typeof fetch,
    })
    expect(await reader.whoami('xoxp-1')).toBeNull()
  })
})
