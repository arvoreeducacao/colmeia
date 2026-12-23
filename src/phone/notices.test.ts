import { describe, expect, it } from 'vitest'
import { sha256Hex, signedCallerIdentity } from '../accounts/caller-identity.js'
import {
  PENDING_PAGE,
  PHONE_BODY_HASH_HEADER,
  PHONE_IDENTITY_HEADER,
  PHONE_RETRY_DELAYS_MS,
  type PhoneNotifierOptions,
  phoneNotifierOf,
} from './notices.js'

const env = { PHONE_NOTICES_URL: 'https://notices.example.com/notices' }
const baseUrl = 'https://people.example.com/'
const credentials = { accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'secret', sessionToken: 'session' }
const notice = { ref: 'flowstep:request-1:proposal:1:person-1', email: 'Ana@Example.com', path: PENDING_PAGE }

type Sent = { url: string; init: RequestInit; body: string }

function setup(answers: (number | Error)[] = [202], options: PhoneNotifierOptions = {}) {
  const sent: Sent[] = []
  const pauses: number[] = []
  const logs: string[] = []
  const fetcher = (async (url: string | URL | Request, init: RequestInit = {}) => {
    sent.push({ url: String(url), init, body: String(init.body) })
    const answer = answers[Math.min(sent.length, answers.length) - 1] ?? 202
    if (answer instanceof Error) throw answer
    return new Response(null, { status: answer })
  }) as typeof fetch
  const notify = phoneNotifierOf(env, baseUrl, {
    fetcher,
    credentials: async () => credentials,
    pause: async (ms) => {
      pauses.push(ms)
    },
    log: (message) => logs.push(message),
    ...options,
  })
  if (!notify) throw new Error('the notifier is off')
  return { notify, sent, pauses, logs }
}

const identityOf = (sent: Sent) => {
  const header = (sent.init.headers as Record<string, string>)[PHONE_IDENTITY_HEADER] ?? ''
  const request = JSON.parse(decodeURIComponent(header)) as {
    url: string
    method: string
    headers: { key: string; value: string }[]
  }
  return { header, request, values: new Map(request.headers.map((item) => [item.key, item.value])) }
}

describe('phone notices', () => {
  it('stays off without an address and refuses one that is not https', () => {
    expect(phoneNotifierOf({}, baseUrl)).toBeUndefined()
    expect(phoneNotifierOf({ PHONE_NOTICES_URL: '  ' }, baseUrl)).toBeUndefined()
    expect(() => phoneNotifierOf({ PHONE_NOTICES_URL: 'http://notices.example.com' }, baseUrl)).toThrow(
      'PHONE_NOTICES_URL must be an https URL',
    )
  })

  it('posts a signed notice bound to the hash of the exact body', async () => {
    const { notify, sent, logs } = setup()
    await notify(notice)
    const [post] = sent
    if (!post) throw new Error('nothing was sent')
    expect(post.url).toBe(env.PHONE_NOTICES_URL)
    expect(post.init.method).toBe('POST')
    expect(post.init.signal).toBeInstanceOf(AbortSignal)
    const { header, request, values } = identityOf(post)
    expect(request.url).toBe(
      'https://sts.us-east-1.amazonaws.com?Action=GetCallerIdentity&Version=2011-06-15',
    )
    expect(values.get(PHONE_BODY_HASH_HEADER)).toBe(sha256Hex(post.body))
    expect(values.get('Authorization')).toContain(
      `SignedHeaders=host;x-amz-date;x-amz-security-token;${PHONE_BODY_HASH_HEADER},`,
    )
    const stamp = values.get('x-amz-date') ?? ''
    const at = new Date(stamp.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, '$1-$2-$3T$4:$5:$6Z'))
    expect(header).toBe(
      signedCallerIdentity(credentials, [[PHONE_BODY_HASH_HEADER, sha256Hex(post.body)]], at),
    )
    expect(logs).toEqual([])
  })

  it('says only that something waits, with an opaque id and a page without ids', async () => {
    const { notify, sent } = setup()
    await notify(notice)
    expect(JSON.parse(sent[0]?.body ?? '')).toEqual({
      id: sha256Hex(notice.ref),
      to: ['ana@example.com'],
      title: 'Algo na Colmeia espera você',
      body: 'Toque para ver o que falta.',
      url: 'https://people.example.com/decide',
    })
    expect(sent[0]?.body).not.toContain('person-1')
    expect(sent[0]?.body).not.toContain('request-1')
  })

  it('does not repeat a refusal', async () => {
    for (const status of [400, 401]) {
      const { notify, sent, pauses, logs } = setup([status])
      await notify(notice)
      expect(sent).toHaveLength(1)
      expect(pauses).toEqual([])
      expect(logs).toEqual([`phone notice not sent: status ${status}`])
    }
  })

  it('repeats a server failure with the same id and stops when it goes through', async () => {
    const { notify, sent, pauses, logs } = setup([503, new TypeError('fetch failed'), 202])
    await notify(notice)
    expect(sent).toHaveLength(3)
    expect(new Set(sent.map((post) => post.body)).size).toBe(1)
    expect(pauses).toEqual([...PHONE_RETRY_DELAYS_MS])
    expect(logs).toEqual([])
  })

  it('gives up after three attempts, without throwing or logging who it was for', async () => {
    const { notify, sent, logs } = setup([new Error('ana@example.com is unreachable')])
    await expect(notify(notice)).resolves.toBeUndefined()
    expect(sent).toHaveLength(3)
    expect(logs).toEqual(['phone notice not sent: Error'])
  })

  it('does not throw when there are no credentials to sign with', async () => {
    const { notify, sent, logs } = setup([202], {
      credentials: async () => {
        throw new Error('no credentials')
      },
    })
    await expect(notify(notice)).resolves.toBeUndefined()
    expect(sent).toEqual([])
    expect(logs).toEqual(['phone notice not sent: Error'])
  })
})
