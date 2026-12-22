import { createHmac } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { people } from '../../core/fixtures.js'
import { testDatabaseUrl } from '../../db/test-database.js'
import { createHarness, type Harness, NOW } from '../test-harness.js'
import * as outreach from './linkedin.js'
import { profileLockOf } from './profile-lock.js'
import { type SourcingConfig, SourcingService, type ThreadReader } from './service.js'

const RUI = 'https://www.linkedin.com/in/rui-matos/'
const IARA = 'https://www.linkedin.com/in/iara-lima/'
const LIST = `Rui Matos|${RUI}, Iara Lima|https://br.linkedin.com/in/Iara-Lima?x=1`

describe('the list of profiles that sourcing is locked to', () => {
  it('is off only when the variable is absent', () => {
    expect(profileLockOf(undefined)).toBeNull()
  })

  it.each([
    '',
    ' , ',
    RUI,
    `|${RUI}`,
    'Rui Matos|https://example.com/in/rui-matos',
    'Rui Matos|https://www.linkedin.com/in/',
    `${LIST},Caio Nunes`,
  ])('refuses to start with "%s"', (raw) => {
    expect(() => profileLockOf(raw)).toThrow('SOURCING_ONLY_PROFILES')
  })

  it('allows only the listed profiles, however the address is written', () => {
    const lock = profileLockOf(LIST)
    expect(lock?.allows(RUI)).toBe(true)
    expect(lock?.allows('https://pt.linkedin.com/in/RUI-matos?trk=a')).toBe(true)
    expect(lock?.allows(IARA)).toBe(true)
    expect(lock?.allows('https://www.linkedin.com/in/rui-matos-2/')).toBe(false)
    expect(lock?.allows('https://example.com/in/rui-matos/')).toBe(false)
    expect(lock?.allows(null)).toBe(false)
  })
})

const SERVICE = 'https://linkedin.example.com'
const SECRET = 'w'.repeat(32)

describe.skipIf(!testDatabaseUrl)('active sourcing locked to a list of profiles', () => {
  let h: Harness
  let opening: { id: string; slug: string }
  let hits: { name: string; subtitle: string; detail: string; url: string }[]
  let searchStatus = 200
  const calls: { path: string; body: Record<string, unknown> }[] = []
  const thread = {
    mailbox: 'team@example.com',
    messages: [{ id: 'm1', from: 'someone@example.org', text: 'Como funciona a vaga?' }],
  }
  const reader: ThreadReader = {
    thread: async (id) => (id === 'thread-1' ? thread : { ...thread, messages: [] }),
  }

  const linkedIn = { baseUrl: SERVICE, token: 't'.repeat(24), webhookSecret: SECRET, access: null }
  const base = { baseUrl: 'https://people.example.com', secret: 's'.repeat(32), searchOnOpen: false }
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input)
    if (!url.startsWith(SERVICE)) return fetch(input, init)
    const path = url.slice(SERVICE.length)
    calls.push({ path, body: JSON.parse(String(init?.body ?? '{}')) })
    const search = path === '/tools/search_people'
    return new Response(JSON.stringify({ data: search ? hits : { status: 'sent' } }), {
      status: search ? searchStatus : 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  const sent = (path: string) =>
    calls.filter((call) => call.path === path).map((call) => String(call.body.profile))
  const service = (extra: Partial<SourcingConfig> = {}) =>
    new SourcingService(
      h.recruiting.context,
      h.recruiting.prospects,
      {
        ...base,
        linkedIn: {
          client: new outreach.LinkedInClient(linkedIn, fakeFetch),
          accounts: new outreach.LinkedInAccountStore(h.pool),
        },
        ...extra,
      },
      reader,
    )
  const search = () => h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/prospects/search`)
  const all = () => h.recruiting.prospects.list({ openingId: opening.id })
  const seed = async (name: string, profileUrl: string | null, email: string | null) =>
    h.recruiting.prospects.create({
      openingId: opening.id,
      name,
      city: 'Recife',
      headline: 'SDR',
      profileUrl,
      foundVia: 'manual',
      foundWhere: 'site pessoal',
      why: 'Faz pré-vendas.',
      email,
      outreach: JSON.stringify({ subject: 'Vaga', opening: 'Oi!', note: 'Oi!' }),
      addedBy: null,
    })

  beforeAll(async () => {
    h = await createHarness(
      {},
      { sourcing: { ...base, onlyProfiles: profileLockOf(LIST) }, linkedIn, fetch: fakeFetch },
    )
    h.gateway.answer('recruiting.sourcing_outreach', { subject: 'Vaga', opening: 'Oi!', note: 'Oi!' })
    h.gateway.answer('recruiting.sourcing_reply', {
      intent: 'question',
      summary: 'Perguntou da vaga.',
      answer: 'É remota.',
    })
  })

  beforeEach(async () => {
    searchStatus = 200
    hits = [
      { name: 'Rui Matos', subtitle: 'SDR', detail: 'São Paulo', url: RUI },
      {
        name: 'Rui Matos',
        subtitle: 'Vendas',
        detail: 'Natal',
        url: 'https://www.linkedin.com/in/rui-matos-2/',
      },
    ]
    await h.pool.query('DELETE FROM recruiting_prospects')
    await h.pool.query('DELETE FROM recruiting_linkedin_accounts')
    opening = await h.openOpening()
    await h.call(people.manager, 'PUT', `/openings/${opening.id}/setup/message-approval`, {
      kind: 'outreach',
      required: false,
    })
    await h.call(people.manager, 'POST', '/linkedin/connect')
    const body = JSON.stringify({
      event: 'linkedin_connected',
      account: 'colmeia-otavio',
      ownerEmail: 'otavio@example.com',
    })
    await h.app.request('/public/recruiting/linkedin/webhook', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-arvore-signature': createHmac('sha256', SECRET).update(body).digest('hex'),
      },
      body,
    })
    calls.length = 0
    h.messenger.sent.length = 0
  })

  afterAll(() => h.close())

  it('finds and invites only the listed people, without the web search', async () => {
    const response = await search()
    expect(response.body.found).toBe(2)
    expect((await all()).map((p) => p.profileUrl?.toLowerCase()).sort()).toEqual([IARA, RUI])
    expect(
      sent('/tools/send_connection_invite')
        .map((url) => url.toLowerCase())
        .sort(),
    ).toEqual([IARA, RUI])
    expect(h.gateway.calls.some((call) => call.feature === 'recruiting.sourcing_search')).toBe(false)
    calls.length = 0
    expect((await search()).body.found).toBe(0)
    expect(calls.some((call) => call.path === '/tools/search_people')).toBe(false)
  })

  it('still finds the listed people when the LinkedIn search fails', async () => {
    searchStatus = 500
    expect((await search()).body.found).toBe(2)
    expect(calls.filter((call) => call.path === '/tools/search_people')).toHaveLength(1)
  })

  it('refuses a person outside the list added by hand and accepts one on it', async () => {
    const add = (profileUrl: string | null) =>
      h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/prospects`, {
        name: 'Rui Matos',
        city: null,
        headline: null,
        profileUrl,
        foundWhere: 'site pessoal',
        why: 'Faz pré-vendas.',
        email: 'rui@example.org',
      })
    expect((await add('https://www.linkedin.com/in/rui-matos-2/')).status).toBe(409)
    expect((await add(null)).status).toBe(409)
    expect((await add(RUI)).status).toBe(201)
    await service({ onlyProfiles: profileLockOf(LIST) }).tick()
    expect(h.messenger.sent.map((message) => message.to)).toEqual(['rui@example.org'])
  })

  it('leaves past candidates out', async () => {
    const full = await h.recruiting.context.deps.store.getOpening(opening.id)
    const past = {
      name: 'Caio Nunes',
      city: null,
      email: 'caio@example.org',
      openingTitle: 'SDR',
      stage: 'Entrevista',
      why: 'Foi bem.',
    }
    expect(
      await service({ onlyProfiles: profileLockOf(LIST) }).addPastCandidate(full as never, past, null),
    ).toBeUndefined()
    expect(await all()).toEqual([])
  })

  it('sends nothing to people outside the list who were found, approved or contacted before the lock', async () => {
    const other = 'https://www.linkedin.com/in/caio-nunes/'
    const old = new Date(NOW.getTime() - 8 * 24 * 60 * 60 * 1000).toISOString()
    const manager = (await h.recruiting.context.deps.store.getOpening(opening.id))?.hiringManagerId as string
    const prepare = async () => {
      await h.pool.query('DELETE FROM recruiting_prospects')
      await seed('Found Mail', null, 'found@example.org')
      await seed('Found Linked', 'https://www.linkedin.com/in/found-linked/', null)
      const approved = await seed('Approved Mail', null, 'approved@example.org')
      await h.recruiting.prospects.update(approved.id, { status: 'approved', channel: 'email' })
      const invited = await seed('Approved Linked', other, null)
      await h.recruiting.prospects.update(invited.id, {
        status: 'approved',
        channel: 'linkedin',
        senderId: manager,
      })
      const accepted = await seed('Accepted Linked', 'https://www.linkedin.com/in/accepted/', null)
      await h.recruiting.prospects.update(accepted.id, {
        status: 'contacted',
        channel: 'linkedin',
        senderId: manager,
        contactedAt: old,
      })
      const mailed = await seed('Mailed', null, 'mailed@example.org')
      await h.recruiting.prospects.update(mailed.id, {
        status: 'contacted',
        channel: 'email',
        thread: 'thread-1',
        contactedAt: old,
      })
      await h.pool.query('UPDATE recruiting_prospects SET updated_at = $1', [old])
      calls.length = 0
      h.messenger.sent.length = 0
    }
    await prepare()
    await service({ onlyProfiles: profileLockOf(LIST) }).tick()
    expect(h.messenger.sent).toEqual([])
    expect(calls).toEqual([])
    const ids = (await all()).filter((p) => p.status === 'found').map((p) => p.id)
    const approve = await h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/prospects/approve`, {
      prospectIds: ids,
    })
    expect(approve.status).toBe(409)

    await prepare()
    await service().tick()
    expect(h.messenger.sent.map((message) => message.to).sort()).toEqual([
      'approved@example.org',
      'found@example.org',
      'mailed@example.org',
      'mailed@example.org',
    ])
    expect(sent('/tools/send_connection_invite').sort()).toEqual([
      other,
      'https://www.linkedin.com/in/found-linked/',
    ])
    expect(sent('/tools/send_message')).toEqual(['https://www.linkedin.com/in/accepted/'])
  })
})
