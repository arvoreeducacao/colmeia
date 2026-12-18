import { describe, expect, it } from 'vitest'
import { createSlackChannelList, createSlackDirect } from './web-api.js'

const reply = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })

describe('slack direct messages', () => {
  it('finds a person by e-mail and opens the conversation with a direct message', async () => {
    const calls: { url: string; body: string }[] = []
    const fetcher = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: String(init.body) })
      if (url.endsWith('users.lookupByEmail')) return reply({ ok: true, user: { id: 'U1' } })
      return reply({ ok: true, channel: 'D1', ts: '171.1' })
    }) as unknown as typeof fetch
    const slack = createSlackDirect('xoxb-test', fetcher)
    expect(await slack.userByEmail('ana@example.com')).toBe('U1')
    expect(await slack.direct('U1', { text: 'Oi' })).toEqual({ channel: 'D1', ts: '171.1' })
    expect(calls[0]?.body).toBe('email=ana%40example.com')
    expect(JSON.parse(calls[1]?.body ?? '{}')).toMatchObject({ channel: 'U1', text: 'Oi' })
  })

  it('returns nobody for an unknown e-mail, a bot or a deleted account', async () => {
    const answers = [
      { ok: false, error: 'users_not_found' },
      { ok: true, user: { id: 'B1', is_bot: true } },
      { ok: true, user: { id: 'U2', deleted: true } },
    ]
    const fetcher = (async () => reply(answers.shift())) as unknown as typeof fetch
    const slack = createSlackDirect('xoxb-test', fetcher)
    for (let index = 0; index < 3; index++) expect(await slack.userByEmail('x@example.com')).toBeNull()
  })

  it('fails loudly on any other Slack error', async () => {
    const fetcher = (async () => reply({ ok: false, error: 'missing_scope' })) as unknown as typeof fetch
    await expect(createSlackDirect('xoxb-test', fetcher).userByEmail('x@example.com')).rejects.toThrow(
      'missing_scope',
    )
  })
})

describe('slack channel list', () => {
  it('lists only the channels the bot is in, across pages, sorted by name', async () => {
    const bodies: string[] = []
    const pages = [
      {
        ok: true,
        channels: [
          { id: 'C2', name: 'gente', is_member: true },
          { id: 'C3', name: 'geral', is_member: false },
        ],
        response_metadata: { next_cursor: 'next' },
      },
      { ok: true, channels: [{ id: 'G1', name: 'contratacao', is_member: true }] },
    ]
    const fetcher = (async (_url: string, init: RequestInit) => {
      bodies.push(String(init.body))
      return reply(pages.shift())
    }) as unknown as typeof fetch
    const list = createSlackChannelList('xoxb-test', fetcher)
    expect(await list.memberChannels()).toEqual([
      { id: 'G1', name: 'contratacao' },
      { id: 'C2', name: 'gente' },
    ])
    expect(bodies[1]).toContain('cursor=next')
  })

  it('falls back to public channels when private ones are out of scope', async () => {
    const answers = [
      { ok: false, error: 'missing_scope' },
      { ok: true, channels: [{ id: 'C2', name: 'gente', is_member: true }] },
    ]
    const fetcher = (async () => reply(answers.shift())) as unknown as typeof fetch
    expect(await createSlackChannelList('xoxb-test', fetcher).memberChannels()).toEqual([
      { id: 'C2', name: 'gente' },
    ])
  })
})
