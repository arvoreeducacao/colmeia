import { describe, expect, it, vi } from 'vitest'
import type { AgentAction } from '../../agents/actions.js'
import { createFakeGateway } from '../../agents/fake-gateway.js'
import type { ComplianceEvidence } from '../../compliance/vault.js'
import { createDirectReader, type DirectChannel, type DirectMessage, type DirectReader } from './client.js'
import { DirectConduct, type DirectConductDeps, dayWindow } from './index.js'

const NOW = new Date('2026-12-18T12:00:00Z')
const at = (time: string) => String(Date.parse(`2026-12-17T${time}Z`) / 1000)

const people = {
  U1: { personId: 'p1', email: 'ana@example.com' },
  U2: { personId: 'p2', email: 'bruno@example.com' },
  U3: { personId: 'p3', email: 'carla@example.com' },
  U9: { personId: 'p9', email: 'outsider@example.com' },
}

type Setup = {
  connected?: (keyof typeof people)[]
  channels?: Record<string, DirectChannel[]>
  members?: Record<string, string[]>
  messages?: Record<string, DirectMessage[]>
  flagged?: number[]
  compliance?: boolean
  failMessages?: boolean
  badToken?: string[]
}

function setup(options: Setup = {}) {
  const connected = options.connected ?? ['U1', 'U2', 'U3']
  const sealed: ComplianceEvidence[] = []
  const known = new Set<string>()
  const records: AgentAction[] = []
  const reads: string[] = []
  const gateway = createFakeGateway({
    slack_direct_conduct: () => ({ conduct: (options.flagged ?? []).map((line) => ({ line })) }),
  })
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
    async messages(_token, channel) {
      reads.push(channel)
      if (options.failMessages) throw new Error('slack is down')
      return options.messages?.[channel] ?? []
    },
  }
  const deps: DirectConductDeps = {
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
        return entry ? { workEmail: entry.email, status: 'active' } : undefined
      },
    },
    gateway,
    actions: {
      async list(subjectRef) {
        return records.filter((record) => record.subjectRef === subjectRef)
      },
      async record(entry) {
        records.push({ ...entry, id: String(records.length), occurredAt: NOW.toISOString() })
      },
    },
    compliance:
      options.compliance === false
        ? null
        : {
            vault: {
              async seal(evidence) {
                sealed.push(evidence)
                return {
                  id: `case-${sealed.length}`,
                  objectKey: `cases/${sealed.length}`,
                  recipients: ['lia'],
                }
              },
            },
            store: {
              async has(key) {
                return known.has(key)
              },
              async record(row) {
                known.add(row.dedupeKey)
              },
            },
          },
    index: (field, value) => `${field}|${value}`,
    reader,
    timeZone: 'America/Sao_Paulo',
    now: () => NOW,
  }
  return { service: new DirectConduct(deps), sealed, records, reads, gateway, known }
}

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

describe('reading direct messages for conduct', () => {
  it('seals a case for a one-to-one between two connected people, read once', async () => {
    const h = setup({ ...oneOnOne, flagged: [1] })
    const run = await h.service.runOnce()
    expect(run).toMatchObject({
      status: 'read',
      day: '2026-12-17',
      conversations: 1,
      read: 1,
      cases: 1,
      failed: 0,
    })
    expect(h.reads).toEqual(['D1'])
    expect(h.sealed).toEqual([
      {
        source: 'slack_dm',
        externalId: 'D1:2026-12-17',
        heldOn: '2026-12-17',
        participants: ['ana@example.com', 'bruno@example.com'],
        conduct: [Number(at('15:30:10'))],
        transcript:
          '09:00 ana@example.com: bom dia\n12:30 bruno@example.com: you are useless, @ana@example.com',
      },
    ])
    expect(h.gateway.calls).toHaveLength(1)
  })

  it('does not read the same day twice, and does not seal the same case twice', async () => {
    const h = setup({ ...oneOnOne, flagged: [1] })
    await h.service.runOnce()
    expect((await h.service.runOnce()).status).toBe('already_read')
    expect(h.reads).toHaveLength(1)
    h.records.length = 0
    await h.service.runOnce()
    expect(h.sealed).toHaveLength(1)
  })

  it('seals nothing when the reader finds no conduct', async () => {
    const h = setup({ ...oneOnOne, flagged: [] })
    const run = await h.service.runOnce()
    expect(run).toMatchObject({ status: 'read', read: 1, cases: 0 })
    expect(h.sealed).toEqual([])
  })

  it('ignores line numbers the reader invents', async () => {
    const h = setup({ ...oneOnOne, flagged: [7] })
    await h.service.runOnce()
    expect(h.sealed).toEqual([])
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
      flagged: [0],
    }
    const h = setup(group)
    await h.service.runOnce()
    expect(h.reads).toEqual(['G1'])
    expect(h.sealed.map((item) => item.participants)).toEqual([
      ['ana@example.com', 'bruno@example.com', 'carla@example.com'],
    ])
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
      flagged: [0],
    })
    const run = await h.service.runOnce()
    expect(run).toMatchObject({ conversations: 0 })
    expect(h.reads).toEqual([])
  })

  it('leaves a conversation out as soon as one member is no longer connected', async () => {
    const h = setup({ ...oneOnOne, flagged: [1], connected: ['U1'] })
    await h.service.runOnce()
    expect(h.reads).toEqual([])
    expect(h.sealed).toEqual([])
  })

  it('leaves out a person whose token no longer belongs to them', async () => {
    const h = setup({ ...oneOnOne, flagged: [1], badToken: ['xoxp-U2'] })
    await h.service.runOnce()
    expect(h.reads).toEqual([])
  })

  it('does nothing without the compliance vault', async () => {
    const h = setup({ ...oneOnOne, flagged: [1], compliance: false })
    expect((await h.service.runOnce()).status).toBe('off')
    expect(h.reads).toEqual([])
    expect(h.gateway.calls).toEqual([])
    expect(h.records).toEqual([])
  })

  it('keeps no message text and no names outside the vault', async () => {
    const h = setup({ ...oneOnOne, flagged: [1] })
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    await h.service.runOnce()
    errors.mockRestore()
    const kept = JSON.stringify(h.records)
    expect(kept).not.toContain('useless')
    expect(kept).not.toContain('example.com')
    expect(kept).not.toContain('D1')
  })

  it('tries the day again after a failure and gives up after three failed runs', async () => {
    const h = setup({ ...oneOnOne, flagged: [1], failMessages: true })
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect((await h.service.runOnce()).status).toBe('failed')
    expect((await h.service.runOnce()).status).toBe('failed')
    expect((await h.service.runOnce()).status).toBe('failed')
    expect((await h.service.runOnce()).status).toBe('gave_up')
    expect(errors.mock.calls.flat().join(' ')).not.toContain('example.com')
    errors.mockRestore()
    expect(h.reads).toHaveLength(3)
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
          { ts: inside, user: 'U1', text: 'thread', thread_ts: inside, reply_count: 1 },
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
  })

  it('treats a revoked token as no owner', async () => {
    const reader = createDirectReader({
      fetch: (async () => reply({ ok: false, error: 'token_revoked' })) as unknown as typeof fetch,
    })
    expect(await reader.whoami('xoxp-1')).toBeNull()
  })
})
