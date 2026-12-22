import { readFileSync } from 'node:fs'
import { createContext, runInContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const claims = { email: 'reviews@company.example', aud: 'script-client' }
const identityToken = `header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`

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
  const logs: string[] = []
  const codes = [...(options.codes ?? [])]
  const label = { name: 'colmeia/glassdoor-forwarded' }
  const properties = options.properties ?? {
    COLMEIA_REVIEW_INBOUND_URL: 'https://hooks.example/inbound',
  }
  const context = createContext({
    console: { log: (line: string) => logs.push(line) },
    Utilities: {
      base64DecodeWebSafe: (value: string) => Buffer.from(value, 'base64url'),
      newBlob: (bytes: Buffer) => ({ getDataAsString: () => bytes.toString('utf8') }),
    },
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
      getIdentityToken: () => identityToken,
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
  return { context, posts, labeled, created, triggers, queries, logs }
}

const run = (box: ReturnType<typeof sandbox>) =>
  runInContext('forwardGlassdoorAlerts()', box.context) as number

describe('glassdoor alert forwarder (Apps Script)', () => {
  it('posts each new Glassdoor email with the mailbox identity and labels the thread', () => {
    const box = sandbox({ threads: [[{ id: 'm1', header: '<alert-1@mail.example>' }]] })
    expect(run(box)).toBe(1)
    expect(box.queries[0]).toContain('from:glassdoor ')
    expect(box.queries[0]).toContain('-label:colmeia-glassdoor-forwarded')
    expect(box.posts).toHaveLength(1)
    expect(box.posts[0]?.url).toBe('https://hooks.example/inbound')
    expect(box.posts[0]?.options.headers.Authorization).toBe(`Bearer ${identityToken}`)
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

  it('stops before reading mail when the address of Colmeia is missing', () => {
    const box = sandbox({ properties: {}, threads: [[{ id: 'a', header: null }]] })
    expect(() => run(box)).toThrow('set COLMEIA_REVIEW_INBOUND_URL')
    expect(box.queries).toEqual([])
  })

  it('shows the mailbox and the script code that Colmeia needs', () => {
    const box = sandbox({ threads: [] })
    runInContext('showScriptIdentity()', box.context)
    expect(box.logs).toEqual(['Caixa: reviews@company.example\nCódigo do script: script-client'])
  })

  it.each([
    [400, 'Conexão pronta.'],
    [401, 'A Colmeia não aceitou a conexão (resposta 401).'],
  ])('tests the connection with an empty request, answer %i', (code, line) => {
    const box = sandbox({ threads: [], codes: [code] })
    runInContext('testColmeiaConnection()', box.context)
    expect(box.posts[0]?.options.payload).toBe('{}')
    expect(box.logs).toEqual([line])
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
