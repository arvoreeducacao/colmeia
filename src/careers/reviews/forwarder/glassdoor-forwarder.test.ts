import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('./glassdoor-forwarder.gs', import.meta.url), 'utf8')

type FakeMessage = { id: string; header: string | null }
type Post = { url: string; options: { headers: Record<string, string>; payload: string } }

function sandbox(options: {
  properties?: Record<string, string>
  threads: FakeMessage[][]
  codes?: number[]
  labelExists?: boolean
}) {
  const posts: Post[] = []
  const labeled: number[] = []
  const created: string[] = []
  const triggers: { handler: string; deleted: boolean }[] = [
    { handler: 'forwardGlassdoorAlerts', deleted: false },
  ]
  const queries: string[] = []
  const codes = [...(options.codes ?? [])]
  const label = { name: 'colmeia/glassdoor-forwarded' }
  const properties = options.properties ?? {
    COLMEIA_REVIEW_INBOUND_URL: 'https://hooks.example/inbound',
    COLMEIA_REVIEW_INBOUND_TOKEN: 'token-for-tests',
  }
  const context = createContext({
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (key: string) => properties[key] ?? null }),
    },
    GmailApp: {
      getUserLabelByName: () => (options.labelExists ? label : null),
      createLabel: (name: string) => {
        created.push(name)
        return label
      },
      search: (query: string) => {
        queries.push(query)
        return options.threads.map((messages, index) => ({
          getMessages: () =>
            messages.map((message) => ({
              getHeader: () => message.header,
              getId: () => message.id,
              getFrom: () => 'Glassdoor <noreply@glassdoor.com>',
              getSubject: () => 'New review',
              getPlainBody: () => 'plain body',
              getBody: () => '<p>html body</p>',
              getDate: () => new Date('2026-12-15T12:00:00Z'),
            })),
          addLabel: () => labeled.push(index),
        }))
      },
    },
    UrlFetchApp: {
      fetch: (url: string, init: Post['options']) => {
        posts.push({ url, options: init })
        return { getResponseCode: () => codes.shift() ?? 202 }
      },
    },
    ScriptApp: {
      getProjectTriggers: () =>
        triggers.map((trigger) => ({ getHandlerFunction: () => trigger.handler, trigger })),
      deleteTrigger: (wrapped: { trigger: { deleted: boolean } }) => {
        wrapped.trigger.deleted = true
      },
      newTrigger: (handler: string) => ({
        timeBased: () => ({
          everyMinutes: (minutes: number) => ({
            create: () => triggers.push({ handler: `${handler}@${minutes}`, deleted: false }),
          }),
        }),
      }),
    },
  })
  runInContext(source, context)
  return { context, posts, labeled, created, triggers, queries }
}

const run = (box: ReturnType<typeof sandbox>) =>
  runInContext('forwardGlassdoorAlerts()', box.context) as number

describe('glassdoor alert forwarder (Apps Script)', () => {
  it('posts each new Glassdoor email with the token and labels the thread', () => {
    const box = sandbox({ threads: [[{ id: 'm1', header: '<alert-1@mail.example>' }]] })
    expect(run(box)).toBe(1)
    expect(box.queries[0]).toContain('from:(glassdoor.com)')
    expect(box.queries[0]).toContain('-label:colmeia-glassdoor-forwarded')
    expect(box.posts).toHaveLength(1)
    expect(box.posts[0]?.url).toBe('https://hooks.example/inbound')
    expect(box.posts[0]?.options.headers.Authorization).toBe('Bearer token-for-tests')
    expect(JSON.parse(box.posts[0]?.options.payload ?? '{}')).toEqual({
      messageId: '<alert-1@mail.example>',
      from: 'Glassdoor <noreply@glassdoor.com>',
      subject: 'New review',
      text: 'plain body',
      html: '<p>html body</p>',
      receivedAt: '2026-12-15T12:00:00.000Z',
      senderVerified: null,
    })
    expect(box.labeled).toEqual([0])
    expect(box.created).toEqual(['colmeia/glassdoor-forwarded'])
  })

  it('falls back to the Gmail id and reuses an existing label', () => {
    const box = sandbox({ threads: [[{ id: 'm2', header: null }]], labelExists: true })
    run(box)
    expect(JSON.parse(box.posts[0]?.options.payload ?? '{}').messageId).toBe('m2')
    expect(box.created).toEqual([])
  })

  it('leaves a thread unlabeled when Colmeia fails, so the next run retries it', () => {
    const box = sandbox({
      threads: [[{ id: 'a', header: null }], [{ id: 'b', header: null }], [{ id: 'c', header: null }]],
      codes: [502, 400, 202],
    })
    expect(run(box)).toBe(2)
    expect(box.labeled).toEqual([1, 2])
  })

  it('still reads the script properties saved under the previous name', () => {
    const box = sandbox({
      properties: {
        ENXAME_REVIEW_INBOUND_URL: 'https://hooks.example/previous',
        ENXAME_REVIEW_INBOUND_TOKEN: 'previous-token',
      },
      threads: [[{ id: 'p1', header: null }]],
    })
    expect(run(box)).toBe(1)
    expect(box.posts[0]?.url).toBe('https://hooks.example/previous')
    expect(box.posts[0]?.options.headers.Authorization).toBe('Bearer previous-token')
  })

  it('stops before reading mail when the script properties are missing', () => {
    const box = sandbox({ properties: {}, threads: [[{ id: 'a', header: null }]] })
    expect(() => run(box)).toThrow('set COLMEIA_REVIEW_INBOUND_URL and COLMEIA_REVIEW_INBOUND_TOKEN')
    expect(box.queries).toEqual([])
  })

  it('installs one ten-minute trigger and removes the old one', () => {
    const box = sandbox({ threads: [] })
    runInContext('installGlassdoorForwarder()', box.context)
    expect(box.triggers).toEqual([
      { handler: 'forwardGlassdoorAlerts', deleted: true },
      { handler: 'forwardGlassdoorAlerts@10', deleted: false },
    ])
  })
})
