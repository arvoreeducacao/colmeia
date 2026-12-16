import { describe, expect, it } from 'vitest'
import { createSlackDirect } from './web-api.js'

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
