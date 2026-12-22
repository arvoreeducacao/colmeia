import { randomUUID } from 'node:crypto'
import { Hono } from 'hono'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentActionLog } from '../agents/actions.js'
import { createFakeGateway } from '../agents/fake-gateway.js'
import type { ModelCall, WebResult } from '../agents/gateway.js'
import type { AuthEnv } from '../auth/middleware.js'
import type { Viewer } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createEmployerBrandModule, loadEmployerBrandConfig } from './index.js'

const token = 'test-token-with-at-least-32-characters'
const channel = 'C0EXAMPLE1'
const terms = { search: ['trabalhar na Exemplo'], ignore: ['exemplo de planta'] }
const env = {
  CAREERS_REVIEW_INBOUND_TOKEN: token,
  EMPLOYER_BRAND_SLACK_CHANNEL: channel,
  EMPLOYER_BRAND_TERMS: JSON.stringify(terms),
}
const monday = new Date('2026-12-21T13:00:00Z')

describe('employer brand configuration', () => {
  it('reads the channel and the first terms, and refuses a channel name', () => {
    expect(loadEmployerBrandConfig(env)).toEqual({ channel, firstTerms: terms })
    expect(loadEmployerBrandConfig({})).toEqual({ channel: null, firstTerms: undefined })
    expect(() => loadEmployerBrandConfig({ EMPLOYER_BRAND_SLACK_CHANNEL: '#people' })).toThrow(
      'id of a Slack',
    )
  })
})

describe.skipIf(!testDatabaseUrl)('employer brand', () => {
  let pool: Pool
  let close: () => Promise<void>
  let people: Viewer
  let now: Date

  beforeAll(async () => {
    ;({ pool, close } = await openTestDatabase())
    const id = randomUUID()
    await pool.query(
      "INSERT INTO people (id, name, work_email, status) VALUES ($1, 'Pessoa Exemplo', 'pessoa@example.com', 'active')",
      [id],
    )
    people = { personId: id, roles: ['employee', 'people_team'] }
  })
  afterAll(() => close())
  beforeEach(async () => {
    now = monday
    await pool.query(
      `TRUNCATE employer_brand_reviews, employer_brand_mentions, employer_brand_themes,
         employer_brand_terms, employer_brand_runs`,
    )
  })

  const page = (n: number) => `https://news.example/${n}`
  const mention = (n: number, title = `Texto ${n}`) => ({
    url: `${page(n)}?utm_source=x`,
    title,
    excerpt: `Trecho ${n}`,
  })
  const result = (n: number): WebResult => ({ url: page(n), title: `Texto ${n}`, age: 'December 1, 2026' })

  function build(found: ReturnType<typeof mention>[] = [], results: WebResult[] = []) {
    const gateway = createFakeGateway({
      employer_brand_search: (call: ModelCall<unknown>) => {
        call.onWebResults?.(results)
        return { mentions: found }
      },
      employer_brand_themes: { themes: [] },
    })
    const post = vi.fn(async (_channel: string, _thread: string | null, _message: { text: string }) => ({
      ts: '1',
    }))
    const module = createEmployerBrandModule({
      pool,
      gateway,
      actions: new AgentActionLog(pool),
      slack: { post },
      company: 'Exemplo',
      baseUrl: 'https://people.example.com',
      env,
      now: () => now,
    })
    const app = new Hono<AuthEnv>()
    let viewer = people
    app.use('*', async (c, next) => {
      c.set('viewer', viewer)
      await next()
    })
    app.route('/', module.routes)
    const send = (path: string, body: unknown, method = 'POST') =>
      app.request(path, {
        method,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    return {
      ...module,
      gateway,
      post,
      app,
      send,
      as: (next: Viewer) => {
        viewer = next
      },
    }
  }

  const email = (n: number) => ({
    messageId: `<alert-${n}@mail.example>`,
    from: 'Glassdoor <noreply@glassdoor.com>',
    subject: 'New review',
    text: `★★★★☆ "Bom lugar ${n}" https://www.glassdoor.com/Reviews/x-RVW9000000${n}.htm`,
    receivedAt: '2026-12-15T12:00:00Z',
  })
  const receive = (brand: ReturnType<typeof build>, n: number) =>
    brand.reviewAlerts?.request('/inbound', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(email(n)),
    })

  it('keeps a review across restarts and tells the channel once', async () => {
    const first = build()
    expect((await first.service.current(people)).sources.glassdoor.state).toBe('waiting')
    expect(await (await receive(first, 1))?.json()).toEqual({ status: 'notified' })
    const second = build()
    expect(await (await receive(second, 1))?.json()).toEqual({ status: 'duplicate' })
    expect(first.post).toHaveBeenCalledWith(channel, null, {
      text: expect.stringContaining('Avaliação nova da empresa no Glassdoor'),
    })
    expect(second.post).not.toHaveBeenCalled()
    const brand = await second.service.current(people)
    expect(brand.sources.glassdoor.state).toBe('on')
    expect(brand.reviews).toMatchObject([{ rating: 4, title: 'Bom lugar 1', readAt: null }])
  })

  it('tells the channel on the next delivery when Slack was down', async () => {
    const brand = build()
    brand.post.mockRejectedValueOnce(new Error('down'))
    expect((await receive(brand, 1))?.status).toBe(502)
    expect(await (await receive(brand, 1))?.json()).toEqual({ status: 'notified' })
    expect((await brand.service.current(people)).reviews).toHaveLength(1)
  })

  it('keeps only pages the search reported and that no ignored term covers', async () => {
    const brand = build([mention(1), mention(2, 'Um exemplo de planta'), mention(3)], [result(1), result(2)])
    await brand.service.seedTerms()
    await brand.service.tick()
    const current = await brand.service.current(people)
    expect(current.mentions).toMatchObject([
      { url: page(1), site: 'news.example', source: 'web', publishedOn: '2026-12-01' },
    ])
    expect(current.sources.search.state).toBe('done')
  })

  it('searches once a day and gives up after three failures', async () => {
    const brand = build([mention(1)], [])
    await brand.service.seedTerms()
    for (let hour = 0; hour < 5; hour += 1) await brand.service.tick()
    const searches = () =>
      brand.gateway.calls.filter((call) => call.feature === 'employer_brand_search').length
    expect(searches()).toBe(3)
    expect((await brand.service.current(people)).sources.search).toEqual({
      state: 'failed',
      lastDoneAt: null,
    })
    now = new Date('2026-12-22T13:00:00Z')
    brand.gateway.answer('employer_brand_search', { mentions: [] })
    await brand.service.tick()
    await brand.service.tick()
    expect(searches()).toBe(4)
  })

  it('does not search before the morning or without terms', async () => {
    const brand = build()
    await brand.service.tick()
    await brand.service.seedTerms()
    now = new Date('2026-12-21T08:00:00Z')
    await brand.service.tick()
    expect(brand.gateway.calls).toHaveLength(0)
  })

  it('tells the channel about new publications once each Monday', async () => {
    const brand = build([mention(1), mention(2)], [result(1), result(2)])
    await brand.service.seedTerms()
    await brand.service.search()
    now = new Date('2026-12-21T11:00:00Z')
    expect(await brand.service.digest()).toBeNull()
    now = monday
    expect(await brand.service.digest()).toBe(2)
    expect(await brand.service.digest()).toBeNull()
    expect(brand.post).toHaveBeenCalledTimes(1)
    expect(brand.post.mock.calls[0]?.[2].text).toContain('2 publicações novas')
  })

  it('leaves old publications out of the Monday message', async () => {
    const brand = build([mention(1)], [result(1)])
    await brand.service.seedTerms()
    await brand.service.search()
    now = new Date('2027-02-01T13:00:00Z')
    expect(await brand.service.digest()).toBe(0)
    expect(brand.post).not.toHaveBeenCalled()
    expect((await brand.service.current(people)).mentions).toHaveLength(1)
  })

  it('keeps a theme only with three texts, and a removed one stays removed', async () => {
    const brand = build([mention(1), mention(2), mention(3)], [result(1), result(2), result(3)])
    brand.gateway.answer('employer_brand_themes', (call: ModelCall<unknown>) => {
      const ids = (JSON.parse(call.prompt) as { texts: { id: string }[] }).texts.map((text) => text.id)
      return {
        themes: [
          { tone: 'praise', title: 'Time acolhedor', evidence: ids },
          { tone: 'complaint', title: 'Pouca base', evidence: [...ids.slice(0, 2), 'made-up'] },
        ],
      }
    })
    await brand.service.seedTerms()
    await brand.service.search()
    const { themes } = await brand.service.current(people)
    expect(themes.map((theme) => theme.title)).toEqual(['Time acolhedor'])
    const response = await brand.send(`/themes/${themes[0]?.id}/dismiss`, { dismissed: true })
    expect((await response.json()).themes).toMatchObject([{ dismissed: true }])
    await brand.service.search()
    expect(brand.gateway.calls.at(-1)?.prompt).toContain(
      '"removed_by_the_people_team_do_not_return":["Time acolhedor"]',
    )
    const undone = await brand.send(`/themes/${themes[0]?.id}/dismiss`, { dismissed: false })
    expect((await undone.json()).themes.filter((theme: { dismissed: boolean }) => theme.dismissed)).toEqual(
      [],
    )
  })

  it('hides a theme when a removed mention leaves it with little evidence', async () => {
    const brand = build([mention(1), mention(2), mention(3)], [result(1), result(2), result(3)])
    brand.gateway.answer('employer_brand_themes', (call: ModelCall<unknown>) => ({
      themes: [
        {
          tone: 'praise',
          title: 'Time acolhedor',
          evidence: (JSON.parse(call.prompt) as { texts: { id: string }[] }).texts.map((text) => text.id),
        },
      ],
    }))
    await brand.service.seedTerms()
    await brand.service.search()
    const { mentions } = await brand.service.current(people)
    const response = await brand.send(`/mentions/${mentions[0]?.id}/dismiss`, { dismissed: true })
    expect((await response.json()).themes).toEqual([])
  })

  it('lets the people team read, mark and edit, and nobody else', async () => {
    const brand = build()
    await receive(brand, 1)
    const { reviews } = await (await brand.app.request('/')).json()
    const read = await brand.send(`/reviews/${reviews[0].id}/read`, { read: true })
    expect((await read.json()).reviews[0].readAt).not.toBeNull()
    const saved = await brand.send('/terms', { search: ['Outra busca'], ignore: [] }, 'PUT')
    expect((await saved.json()).terms).toEqual({ search: ['Outra busca'], ignore: [] })
    expect((await brand.send('/terms', { search: ['x'], ignore: [] }, 'PUT')).status).toBe(400)
    expect((await brand.send(`/mentions/${randomUUID()}/dismiss`, { dismissed: true })).status).toBe(404)
    brand.as({ personId: people.personId, roles: ['employee'] })
    expect((await brand.app.request('/')).status).toBe(403)
    expect((await brand.send('/search', {})).status).toBe(403)
  })

  it('starts a search on request and refuses a second one while it runs', async () => {
    const brand = build()
    expect((await brand.send('/search', {})).status).toBe(409)
    await brand.service.seedTerms()
    let release = () => {}
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    const generate = brand.gateway.generate.bind(brand.gateway)
    brand.gateway.generate = async (call) => {
      await held
      return generate(call)
    }
    const { brand: view, finished } = await brand.service.requestSearch(people)
    expect(view.sources.search.state).toBe('running')
    expect((await brand.send('/search', {})).status).toBe(409)
    release()
    await finished
    expect((await brand.service.current(people)).sources.search.state).toBe('done')
  })
})
