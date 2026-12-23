import { describe, expect, it } from 'vitest'
import { loadAccountsConfig } from './config.js'
import { createServiceSender } from './executor-service.js'
import { createExitService } from './exit-service.js'
import { fakeFetch, headerOf } from './fake-fetch.js'

const base = 'https://executor.example.com'
const exits = `${base}/internal/colmeia/exits`
const env = {
  ACCESS_EXECUTOR_URL: base,
  INTERNAL_ACCESS_CLIENT_ID: 'client-id.access',
  INTERNAL_ACCESS_CLIENT_SECRET: 'client-value',
}
const credentials = async () => ({
  accessKeyId: 'task-id',
  secretAccessKey: 'task-value',
  sessionToken: 'task-token',
})
const serviceWith = (answers: Parameters<typeof fakeFetch>[0]) => {
  const { fetcher, calls } = fakeFetch(answers)
  const at = new Date('2026-12-22T15:00:00.000Z')
  const send = createServiceSender(
    { baseUrl: base, accessHeaders: { 'cf-access-client-id': 'id' } },
    { fetcher, credentials, now: () => at },
  )
  return { service: createExitService(send), calls }
}

describe('exit service', () => {
  it('is off by default and needs the access executor on', () => {
    expect(loadAccountsConfig(env).exits).toBe(false)
    expect(
      loadAccountsConfig({ ...env, ACCESS_EXECUTOR_MODE: 'on', ACCESS_EXECUTOR_EXITS: 'on' }).exits,
    ).toBe(true)
    expect(() =>
      loadAccountsConfig({ ...env, ACCESS_EXECUTOR_MODE: 'read', ACCESS_EXECUTOR_EXITS: 'on' }),
    ).toThrow('ACCESS_EXECUTOR_MODE')
    expect(() => loadAccountsConfig({ ...env, ACCESS_EXECUTOR_EXITS: 'yes' })).toThrow('off or on')
  })

  it('opens an exit and signs each call apart, even in the same second', async () => {
    const answer = { status: 'approved', approvedAt: '2026-12-22T15:01:00Z' }
    const { service, calls } = serviceWith({
      [exits]: [
        { status: 200, body: { status: 'waiting_ok' } },
        { status: 200, body: answer },
      ],
    })
    const ask = {
      requestId: 'r1',
      email: 'a@example.com',
      name: 'A',
      lastDay: '2026-12-29',
      mailTo: null,
      suspendNow: false,
    }
    expect(await service.open(ask)).toEqual({ status: 'waiting_ok', approvedAt: null, link: null })
    expect(await service.open(ask)).toEqual({ ...answer, link: null })
    expect(calls[0]?.init?.body).toBe(JSON.stringify(ask))
    const [first, second] = calls.map((call) => headerOf(call, 'x-colmeia-identity'))
    expect(first).not.toBe(second)
  })

  it('takes the page to confirm from the service only when it is a plain https address', async () => {
    const page = 'https://exits.example.com/exits/r1'
    const links = [page, 'http://exits.example.com/exits/r1', `${page}|Clique>`, 7]
    const { service } = serviceWith({
      [exits]: links.map((link) => ({ status: 200, body: { status: 'waiting_ok', link } })),
    })
    const ask = {
      requestId: 'r1',
      email: 'a@example.com',
      name: 'A',
      lastDay: '2026-12-29',
      mailTo: null,
      suspendNow: false,
    }
    const read: unknown[] = []
    for (const _ of links) read.push((await service.open(ask)).link)
    expect(read).toEqual([page, null, null, null])
  })

  it('acts without a body and reads the reason of a refusal', async () => {
    const { service, calls } = serviceWith({
      [`${exits}/r1/slack-close`]: [{ outcome: 'needs_person', detail: 'É dona do Slack.' }],
      [`${exits}/r1/mail-route`]: [{ status: 409, body: { error: 'not_approved' } }],
      [`${exits}/r1/files`]: [{ files: [] }, { files: [{ id: 1 }] }],
      [`${exits}/r1/cancel`]: [{ status: 200, body: { status: 'cancelled' } }],
    })
    expect(await service.closeSlack('r1')).toEqual({ outcome: 'needs_person', detail: 'É dona do Slack.' })
    expect(calls[0]?.init?.body).toBe('')
    await expect(service.routeMail('r1')).rejects.toMatchObject({ code: 'not_approved' })
    expect(await service.files('r1')).toEqual([])
    await expect(service.files('r1')).rejects.toMatchObject({ code: 'unexpected_answer' })
    await service.cancel('r1')
  })
})
