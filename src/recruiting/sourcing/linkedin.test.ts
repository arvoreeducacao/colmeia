import { createHmac } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { people } from '../../core/fixtures.js'
import { testDatabaseUrl } from '../../db/test-database.js'
import { createHarness, type Harness, NOW } from '../test-harness.js'

const SERVICE = 'https://linkedin.example.com'
const SECRET = 'w'.repeat(32)

type Call = { path: string; body: Record<string, unknown>; gate: string | null }

describe.skipIf(!testDatabaseUrl)('active sourcing through LinkedIn', () => {
  let h: Harness
  let opening: { id: string; slug: string }
  const calls: Call[] = []
  const answers = new Map<string, { status: number; body: unknown }>()

  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input)
    if (!url.startsWith(SERVICE)) return fetch(input, init)
    const path = url.slice(SERVICE.length)
    calls.push({
      path,
      body: JSON.parse(String(init?.body ?? '{}')),
      gate: new Headers(init?.headers).get('cf-access-client-id'),
    })
    const answer = answers.get(path) ?? { status: 200, body: { data: { status: 'sent' } } }
    return new Response(JSON.stringify(answer.body), {
      status: answer.status,
      headers: { 'content-type': 'application/json' },
    })
  }

  const hook = async (event: Record<string, unknown>, secret = SECRET) => {
    const body = JSON.stringify(event)
    const signature = createHmac('sha256', secret).update(body).digest('hex')
    return h.app.request('/public/recruiting/linkedin/webhook', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-arvore-signature': signature },
      body,
    })
  }

  const connectManager = async () => {
    await h.call(people.manager, 'POST', '/linkedin/connect')
    return hook({ event: 'linkedin_connected', account: 'colmeia-otavio', ownerEmail: 'otavio@example.com' })
  }

  beforeAll(async () => {
    h = await createHarness(
      {},
      {
        sourcing: {
          baseUrl: 'https://people.example.com',
          secret: 's'.repeat(32),
          webSearches: 0,
          searchOnOpen: false,
        },
        linkedIn: {
          baseUrl: SERVICE,
          token: 't'.repeat(24),
          webhookSecret: SECRET,
          access: { clientId: 'gate-id', clientSecret: 'g'.repeat(24) },
        },
        fetch: fakeFetch,
      },
    )
    h.gateway.answer('recruiting.sourcing_linkedin', () => ({
      people: [
        { index: 0, why: 'É SDR em uma empresa de software e faz prospecção ativa.' },
        { index: 1, why: 'Faz pré-vendas para escolas há dois anos.' },
      ],
    }))
    h.gateway.answer('recruiting.sourcing_search', () => ({ people: [] }))
    h.gateway.answer('recruiting.sourcing_outreach', {
      subject: 'Vaga de SDR Júnior',
      opening: 'Oi! Vi no seu perfil que você faz prospecção e lembrei da nossa vaga.',
      note: 'Oi! Vi que você faz prospecção e temos uma vaga de SDR que combina com você.',
    })
  })

  beforeEach(async () => {
    calls.length = 0
    answers.clear()
    answers.set('/tools/search_people', {
      status: 200,
      body: {
        data: [
          {
            name: 'Rui Matos',
            subtitle: 'SDR',
            detail: 'São Paulo',
            url: 'https://www.linkedin.com/in/rui-matos/?x=1',
          },
          { name: 'Sem Link', subtitle: 'SDR', detail: null, url: null },
          {
            name: 'Iara Lima',
            subtitle: 'Pré-vendas',
            detail: 'Recife',
            url: 'https://br.linkedin.com/in/iara-lima',
          },
        ],
      },
    })
    answers.set('/login-link', {
      status: 200,
      body: { url: `${SERVICE}/login/abc`, expiresAt: NOW.toISOString() },
    })
    await h.pool.query('DELETE FROM recruiting_prospects')
    await h.pool.query('DELETE FROM recruiting_linkedin_accounts')
    h.messenger.sent.length = 0
    opening = await h.openOpening()
    await h.call(people.manager, 'PUT', `/openings/${opening.id}/setup/message-approval`, {
      kind: 'outreach',
      required: true,
    })
  })

  afterAll(() => h.close())

  it('does not search LinkedIn while the leader has no connected account', async () => {
    const response = await h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/prospects/search`)
    expect(response.body.found).toBe(0)
    expect(calls.map((call) => call.path)).not.toContain('/tools/search_people')
  })

  it('finds people in the LinkedIn search and keeps only who fits, with the profile address', async () => {
    await connectManager()
    calls.length = 0
    const response = await h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/prospects/search`)
    expect(response.body.found).toBe(2)
    const names = response.body.prospects.map((p: { name: string; foundVia: string; profileUrl: string }) => [
      p.name,
      p.foundVia,
      p.profileUrl,
    ])
    expect(names).toEqual([
      ['Rui Matos', 'linkedin_search', 'https://www.linkedin.com/in/rui-matos/'],
      ['Iara Lima', 'linkedin_search', 'https://www.linkedin.com/in/iara-lima/'],
    ])
    expect(calls[0]?.body).toMatchObject({
      account: 'colmeia-otavio',
      keywords: expect.any(String),
      limit: 25,
    })
    expect(calls[0]?.gate).toBe('gate-id')
  })

  it('gives the leader a login link and turns the account on only from a signed event', async () => {
    const link = await h.call(people.manager, 'POST', '/linkedin/connect')
    expect(link.status).toBe(201)
    expect(link.body.url).toBe(`${SERVICE}/login/abc`)
    expect(calls.at(-1)).toEqual({
      path: '/login-link',
      body: { ownerEmail: 'otavio@example.com' },
      gate: 'gate-id',
    })
    expect((await h.call(people.manager, 'GET', '/linkedin')).body.status).toBe('connecting')
    const forged = await hook(
      { event: 'linkedin_connected', account: 'colmeia-otavio', ownerEmail: 'otavio@example.com' },
      'x'.repeat(32),
    )
    expect(forged.status).toBe(401)
    expect((await h.call(people.manager, 'GET', '/linkedin')).body.status).toBe('connecting')
    expect((await connectManager()).status).toBe(200)
    expect((await h.call(people.manager, 'GET', '/linkedin')).body.status).toBe('active')
  })

  it('shows the state of the session the service last saw, not only that the login once finished', async () => {
    await h.call(people.manager, 'POST', '/linkedin/disconnect')
    calls.length = 0
    expect((await h.call(people.manager, 'GET', '/linkedin')).body.session).toBeNull()
    expect(calls.some((call) => call.path === '/tools/get_session_status')).toBe(false)

    await connectManager()
    answers.set('/tools/get_session_status', {
      status: 200,
      body: {
        data: {
          account: 'colmeia-otavio',
          sharedSession: true,
          state: 'down',
          lastOkAt: '2026-12-19T14:00:00.000Z',
          lastFailedAt: '2026-12-20T15:41:00.000Z',
          failingSince: '2026-12-19T21:01:00.000Z',
          failure: 'signed_out',
          profile: { name: 'Otávio Reis', url: 'https://www.linkedin.com/in/otavio-reis-exemplo/?trk=x' },
        },
      },
    })
    const down = await h.call(people.manager, 'GET', '/linkedin')
    expect(down.body.status).toBe('active')
    expect(down.body.session).toEqual({
      state: 'down',
      lastOkAt: '2026-12-19T14:00:00.000Z',
      lastFailedAt: '2026-12-20T15:41:00.000Z',
      failingSince: '2026-12-19T21:01:00.000Z',
      profile: { name: 'Otávio Reis', url: 'https://www.linkedin.com/in/otavio-reis-exemplo/' },
    })
    expect(calls.at(-1)).toEqual({
      path: '/tools/get_session_status',
      body: { account: 'colmeia-otavio' },
      gate: 'gate-id',
    })

    const okAt = (lastOkAt: string) =>
      answers.set('/tools/get_session_status', {
        status: 200,
        body: {
          data: { state: 'ok', lastOkAt, lastFailedAt: null, failingSince: null, profile: null },
        },
      })
    okAt('2026-12-16T12:30:00.000Z')
    expect((await h.call(people.manager, 'GET', '/linkedin')).body.session.state).toBe('ok')
    okAt('2026-12-15T20:00:00.000Z')
    const stale = (await h.call(people.manager, 'GET', '/linkedin')).body.session
    expect(stale.state).toBe('unknown')
    expect(stale.lastOkAt).toBe('2026-12-15T20:00:00.000Z')

    answers.set('/tools/get_session_status', { status: 500, body: { error: 'down' } })
    expect((await h.call(people.manager, 'GET', '/linkedin')).body.session).toEqual({
      state: 'unknown',
      lastOkAt: null,
      lastFailedAt: null,
      failingSince: null,
      profile: null,
    })
    answers.delete('/tools/get_session_status')

    await h.pool.query('UPDATE recruiting_linkedin_accounts SET account = NULL')
    calls.length = 0
    const orphan = await h.call(people.manager, 'GET', '/linkedin')
    expect(orphan.body.status).toBe('active')
    expect(orphan.body.session?.state).toBe('unknown')
    expect(calls.some((call) => call.path === '/tools/get_session_status')).toBe(false)
  })

  it('lets the leader disconnect, which stops the invites from that account', async () => {
    await connectManager()
    const done = await h.call(people.manager, 'POST', '/linkedin/disconnect')
    expect(done.status).toBe(200)
    expect(done.body).toEqual({ disconnected: true })
    expect((await h.call(people.manager, 'GET', '/linkedin')).body.status).toBeNull()
  })

  it('forgets a login that never finished once the link has expired', async () => {
    await h.call(people.manager, 'POST', '/linkedin/connect')
    await h.pool.query(`UPDATE recruiting_linkedin_accounts SET requested_at = now() - interval '21 minutes'`)
    expect((await h.call(people.manager, 'GET', '/linkedin')).body.status).toBeNull()
    await connectManager()
    await h.pool.query(`UPDATE recruiting_linkedin_accounts SET status = 'disconnected'`)
    await h.call(people.manager, 'POST', '/linkedin/connect')
    await h.pool.query(`UPDATE recruiting_linkedin_accounts SET requested_at = now() - interval '21 minutes'`)
    expect((await h.call(people.manager, 'GET', '/linkedin')).body.status).toBe('disconnected')
  })

  it('sends an invite from the leader account after the people team approves, then the message once accepted', async () => {
    await connectManager()
    await h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/prospects/search`)
    const listed = (await h.call(people.peopleTeam, 'GET', `/openings/${opening.id}/prospects`)).body
      .prospects
    const rui = listed.find((p: { name: string }) => p.name === 'Rui Matos')
    expect(rui.linkedIn).toEqual({ by: 'Otavio' })
    expect(rui.email.note).toContain('temos uma vaga de SDR')
    expect(rui.email.manual.startsWith(rui.email.note)).toBe(true)
    answers.set('/tools/get_send_budget', {
      status: 200,
      body: { data: { invitesRemainingToday: 4, invitesRemainingThisWeek: 60 } },
    })
    const room = await h.call(people.peopleTeam, 'GET', `/openings/${opening.id}/prospects/room`)
    expect(room.body).toEqual({ email: 15, linkedIn: 4 })

    const approved = await h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/prospects/approve`, {
      prospectIds: [rui.id],
    })
    expect(approved.body.approved).toBe(1)
    const invite = calls.find((call) => call.path === '/tools/send_connection_invite')
    expect(invite?.body).toMatchObject({
      account: 'colmeia-otavio',
      profile: 'https://www.linkedin.com/in/rui-matos/',
      ref: rui.id,
      idempotencyKey: `colmeia-invite-${rui.id}`,
    })
    expect(String(invite?.body.note).length).toBeLessThanOrEqual(300)
    expect(calls.filter((call) => call.path === '/tools/send_connection_invite')).toHaveLength(1)
    expect(h.messenger.sent).toHaveLength(0)

    const sourcing = h.recruiting.sourcing
    if (!sourcing) throw new Error('sourcing is off')
    const past = new Date(NOW.getTime() - 7 * 60 * 60 * 1000)
    await h.pool.query('UPDATE recruiting_prospects SET updated_at = $1', [past])
    answers.set('/tools/send_message', { status: 422, body: { error: 'not a connection yet' } })
    expect(await sourcing.followLinkedIn()).toBe(0)
    expect(await sourcing.followLinkedIn()).toBe(0)
    expect(calls.filter((call) => call.path === '/tools/send_message')).toHaveLength(1)

    await h.pool.query('UPDATE recruiting_prospects SET updated_at = $1', [past])
    answers.set('/tools/send_message', { status: 200, body: { data: { status: 'sent' } } })
    expect(await sourcing.followLinkedIn()).toBe(1)
    const message = calls.filter((call) => call.path === '/tools/send_message').at(-1)
    expect(String(message?.body.text)).toContain(`https://people.example.com/careers/${opening.slug}`)
    expect(String(message?.body.text)).not.toContain('sair')
    expect(String(message?.body.text)).not.toContain(rui.email.note)

    const detail = await h.call(people.peopleTeam, 'GET', `/openings/${opening.id}`)
    expect(detail.body.activity.map((item: { summary: string }) => item.summary)).toContain(
      'Mandou convite no LinkedIn para 1 pessoa',
    )
  })

  it('takes a reply only from the account that sent the invite', async () => {
    await connectManager()
    await h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/prospects/search`)
    const listed = (await h.call(people.peopleTeam, 'GET', `/openings/${opening.id}/prospects`)).body
      .prospects
    const rui = listed.find((p: { name: string }) => p.name === 'Rui Matos')
    await h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/prospects/approve`, {
      prospectIds: [rui.id],
    })
    const reply = {
      event: 'linkedin_reply',
      participant: 'Rui Matos',
      snippet: 'Tenho interesse!',
      profileUrl: null,
    }
    await hook({ ...reply, account: 'someone-else', ref: rui.id })
    expect((await h.recruiting.prospects.get(rui.id))?.repliedAt).toBeNull()
    await hook({ ...reply, account: 'colmeia-otavio', ref: rui.id })
    expect((await h.recruiting.prospects.get(rui.id))?.status).toBe('interested')
  })

  it('stops at the daily cap of the account and keeps the rest approved for the next day', async () => {
    await connectManager()
    await h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/prospects/search`)
    answers.set('/tools/send_connection_invite', {
      status: 429,
      body: { error: 'cap', scope: 'invites_day', retryAt: NOW.toISOString() },
    })
    const listed = (await h.call(people.peopleTeam, 'GET', `/openings/${opening.id}/prospects`)).body
      .prospects
    await h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/prospects/approve`, {
      prospectIds: listed.map((p: { id: string }) => p.id),
    })
    expect(calls.filter((call) => call.path === '/tools/send_connection_invite')).toHaveLength(1)
    const statuses = (await h.recruiting.prospects.list({ openingId: opening.id })).map((p) => p.status)
    expect(statuses).toEqual(['approved', 'approved'])
  })

  it('leaves people found on LinkedIn for the manual approach when the leader has no account', async () => {
    await connectManager()
    await h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/prospects/search`)
    await h.call(people.manager, 'POST', '/linkedin/disconnect')
    const listed = (await h.call(people.peopleTeam, 'GET', `/openings/${opening.id}/prospects`)).body
      .prospects
    expect(listed.map((p: { linkedIn: unknown }) => p.linkedIn)).toEqual([null, null])
    const approved = await h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/prospects/approve`, {
      prospectIds: listed.map((p: { id: string }) => p.id),
    })
    expect(approved.body.approved).toBe(0)
    expect(calls.some((call) => call.path === '/tools/send_connection_invite')).toBe(false)
  })
})
