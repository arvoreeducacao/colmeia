import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ReviewEvidence } from '../conversations/service.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createTestVault } from '../security/testing.js'
import type { WorkItem } from './model.js'
import { EvidenceSourcesError, EvidenceSourcesService, gatherEvidence } from './service.js'
import { EvidenceSourcesStore } from './store.js'
import { createGitHubWorkReader, type WorkReader } from './work.js'

const person = (id: string, name: string, leaderId: string | null): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: null,
  teamId: null,
  leaderId,
  status: 'active',
  startDate: '2026-01-05',
  endDate: null,
})

const pr: WorkItem = {
  source: 'github',
  kind: 'pull_request',
  at: '2027-03-03',
  title: 'Export the report',
  place: 'reports',
  url: 'https://github.com/example/reports/pull/1',
}
const task: WorkItem = {
  source: 'propolis',
  kind: 'task',
  at: '2027-03-04',
  title: 'New shelf',
  place: 'Reader',
  url: null,
}

const base: ReviewEvidence = {
  meetings: [
    {
      conversationId: 'c1',
      kind: 'one_on_one',
      heldAt: '2027-03-02T14:00:00Z',
      withLeader: true,
      met: [],
      missed: [],
      agreements: [],
    },
  ],
  feedbacks: [
    {
      conversationId: 'c1',
      givenAt: '2027-03-02T14:00:00Z',
      fromLeader: true,
      quote: 'Na reunião',
      suggestion: null,
      channel: 'meeting',
    },
    {
      conversationId: 'c2',
      givenAt: '2027-03-03T14:00:00Z',
      fromLeader: true,
      quote: 'No Slack',
      suggestion: null,
      channel: 'chat',
    },
  ],
  notes: [],
}

describe.skipIf(!testDatabaseUrl)('the evidence sources', () => {
  let pool: Pool
  let close: () => Promise<void>
  let core: CoreStore
  let service: EvidenceSourcesService
  const asked: string[] = []
  const reader = (item: WorkItem): WorkReader => ({
    source: item.source,
    available: async () => true,
    async workOf(target) {
      asked.push(`${item.source}:${target.id}`)
      return [item]
    },
  })
  const viewer = (personId: string, roles: Viewer['roles'] = ['employee']): Viewer => ({ personId, roles })

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    core = new CoreStore(pool, await createTestVault(pool))
    await core.upsertPerson(person(people.ceo, 'Ana', null))
    await core.upsertPerson(person(people.manager, 'Marcos', people.ceo))
    await core.upsertPerson(person(people.analyst, 'Bruna', people.manager))
    await core.upsertPerson(person(people.peopleTeam, 'Lia', people.ceo))
    service = new EvidenceSourcesService({
      store: new EvidenceSourcesStore(pool),
      core,
      slackAvailable: () => true,
      readers: [reader(pr), reader(task)],
    })
  })

  afterAll(async () => {
    await close()
  })

  it('starts with every source and lets only the people team change the company choice', async () => {
    const start = await service.view(viewer(people.manager))
    expect(start.company).toEqual({ sources: ['zumzum', 'slack', 'github', 'propolis'], editable: false })
    expect(start.team).toEqual({ sources: null, editable: true })
    expect(start.available).toEqual({ zumzum: true, slack: true, github: true, propolis: true })
    expect((await service.view(viewer(people.analyst))).team).toBeNull()
    await expect(service.setCompany(viewer(people.manager), { sources: ['zumzum'] })).rejects.toBeInstanceOf(
      EvidenceSourcesError,
    )
    await expect(service.setTeam(viewer(people.analyst), { sources: ['zumzum'] })).rejects.toBeInstanceOf(
      EvidenceSourcesError,
    )
    const saved = await service.setCompany(viewer(people.peopleTeam, ['people_team']), {
      sources: ['propolis', 'zumzum', 'zumzum'],
    })
    expect(saved.company.sources).toEqual(['zumzum', 'propolis'])
    await expect(
      service.setCompany(viewer(people.peopleTeam, ['people_team']), { sources: ['jira'] }),
    ).rejects.toThrow()
  })

  it('uses the choice of the leader of the person, or the company one when the leader has none', async () => {
    const conversations = {
      reviewEvidenceOf: async () => structuredClone(base),
      participantsOf: async () => new Map<string, string[]>(),
    }
    const gather = gatherEvidence(conversations, service, core)
    const reader = { agent: 'test', purpose: 'test' }
    const company = await gather.reviewEvidenceOf(reader, people.analyst, '2027-03-01', '2027-03-31')
    expect(company.meetings).toHaveLength(1)
    expect(company.feedbacks.map((feedback) => feedback.quote)).toEqual(['Na reunião'])
    expect(company.work).toEqual([task])

    await service.setTeam(viewer(people.manager), { sources: ['slack', 'github'] })
    const team = await gather.reviewEvidenceOf(reader, people.analyst, '2027-03-01', '2027-03-31')
    expect(team.meetings).toEqual([])
    expect(team.feedbacks.map((feedback) => feedback.quote)).toEqual(['No Slack'])
    expect(team.work).toEqual([pr])
    expect(asked.at(-1)).toBe(`github:${people.analyst}`)

    const cleared = await service.setTeam(viewer(people.manager), { sources: null })
    expect(cleared.team?.sources).toBeNull()
    const back = await gather.reviewEvidenceOf(reader, people.analyst, '2027-03-01', '2027-03-31')
    expect(back.work).toEqual([task])
  })
})

describe('the GitHub work of a person', () => {
  const config = { org: 'example', auth: { kind: 'token' as const, token: 'gh-token' } }

  it('lists the merged pull requests and the reviews of the person in the organization', async () => {
    const urls: string[] = []
    const fetcher = (async (url: string) => {
      urls.push(decodeURIComponent(url.replaceAll('+', ' ')))
      const authored = url.includes('author%3Abruna') && url.includes('is%3Amerged')
      return new Response(
        JSON.stringify({
          items: [
            {
              title: authored ? 'Export the report' : 'Fix the login',
              html_url: 'https://github.com/example/reports/pull/1',
              repository_url: 'https://api.github.com/repos/example/reports',
              closed_at: '2027-03-03T10:00:00Z',
              updated_at: '2027-03-04T10:00:00Z',
              pull_request: { merged_at: authored ? '2027-03-03T10:00:00Z' : null },
            },
          ],
        }),
        { status: 200 },
      )
    }) as typeof fetch
    const reader = createGitHubWorkReader({ config, loginOf: async () => 'bruna', fetcher })
    const work = await reader.workOf({ id: 'p1', workEmail: 'bruna@example.com' }, '2027-03-01', '2027-03-31')
    expect(work.map((item) => [item.kind, item.title, item.place, item.at])).toEqual([
      ['pull_request', 'Export the report', 'reports', '2027-03-03'],
      ['review', 'Fix the login', 'reports', '2027-03-04'],
    ])
    expect(
      urls.some((url) =>
        url.includes('org:example is:pr author:bruna is:merged merged:2027-03-01..2027-03-31'),
      ),
    ).toBe(true)
    expect(urls.some((url) => url.includes('reviewed-by:bruna -author:bruna'))).toBe(true)
  })

  it('reads nothing for a person without a GitHub account or with an odd login', async () => {
    const fetcher = (async () => {
      throw new Error('no call expected')
    }) as unknown as typeof fetch
    const none = createGitHubWorkReader({ config, loginOf: async () => null, fetcher })
    expect(await none.workOf({ id: 'p1', workEmail: 'x@example.com' }, '2027-03-01', '2027-03-31')).toEqual(
      [],
    )
    const odd = createGitHubWorkReader({ config, loginOf: async () => 'a b', fetcher })
    expect(await odd.workOf({ id: 'p1', workEmail: 'x@example.com' }, '2027-03-01', '2027-03-31')).toEqual([])
  })

  it('says the source is off while the app has no permission to read pull requests', async () => {
    let calls = 0
    const fetcher = (async (url: string) => {
      calls += 1
      if (url.endsWith('/installation')) return new Response(JSON.stringify({ id: 7 }), { status: 200 })
      return new Response('{}', { status: 422 })
    }) as typeof fetch
    const { generateKeyPairSync } = await import('node:crypto')
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const reader = createGitHubWorkReader({
      config: {
        org: 'example',
        auth: {
          kind: 'app',
          appId: '1',
          privateKey: privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(),
        },
      },
      loginOf: async () => 'bruna',
      fetcher,
    })
    expect(await reader.available()).toBe(false)
    expect(await reader.available()).toBe(false)
    expect(calls).toBe(2)
  })
})
