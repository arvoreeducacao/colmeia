import { describe, expect, it } from 'vitest'
import { ExecutorFailure } from '../access/ports.js'
import { person } from '../access/testing.js'
import { arvoreExecutorConfigOf, createArvoreExecutor } from './arvore-executor.js'
import { fakeFetch, headerOf } from './fake-fetch.js'

const base = 'https://platform.example.com/api'
const config = { baseUrl: base, writeKey: 'write-1', readKey: 'read-1' }
const ana = person('00000000-0000-4000-8000-000000000002', 'Ana Prado')
const grantOf = (accountRef: string | null) => ({
  id: 'g1',
  personId: ana.id,
  systemId: 'arvore',
  scope: null,
  source: 'package' as const,
  positionId: null,
  status: 'active' as const,
  grantedAt: '2026-12-01T12:00:00.000Z',
  revokedAt: null,
  accountRef,
})

describe('arvore executor', () => {
  it('creates the admin with the write key and keeps the user id', async () => {
    const { fetcher, calls } = fakeFetch({
      [`${base}/internal/colmeia/admins`]: [{ userId: 12, email: ana.workEmail, created: true }],
    })
    expect(await createArvoreExecutor(config, fetcher).grant(ana, {})).toEqual({
      outcome: 'created',
      accountRef: '12',
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]?.init?.method).toBe('POST')
    expect(calls[0]?.init?.redirect).toBe('manual')
    expect(headerOf(calls[0], 'x-api-key')).toBe('write-1')
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ email: ana.workEmail, name: ana.name })
  })

  it('reports an account that already exists', async () => {
    const { fetcher } = fakeFetch({
      [`${base}/internal/colmeia/admins`]: [{ userId: 12, email: ana.workEmail, created: false }],
    })
    expect(await createArvoreExecutor(config, fetcher).grant(ana, {})).toEqual({
      outcome: 'existing',
      accountRef: '12',
    })
  })

  it('maps the refusals of the platform to readable reasons', async () => {
    for (const [status, code] of [
      [409, 'not_staff_or_left'],
      [400, 'email_outside_domain'],
      [403, 'key_refused'],
      [429, 'daily_limit_reached'],
      [503, 'daily_limit_unavailable'],
      [500, 'platform_error'],
    ] as const) {
      const { fetcher } = fakeFetch({ [base]: [{ status, body: { message: 'internal detail' } }] })
      const failure = await createArvoreExecutor(config, fetcher)
        .grant(ana, {})
        .catch((error: unknown) => error)
      expect(failure).toBeInstanceOf(ExecutorFailure)
      expect((failure as ExecutorFailure).code).toBe(code)
      expect((failure as ExecutorFailure).message).not.toContain('internal detail')
    }
  })

  it('explains why the platform refused to remove an account', async () => {
    for (const [status, code] of [
      [409, 'never_left_admin'],
      [423, 'protected_account'],
      [429, 'daily_limit_reached'],
      [503, 'daily_limit_unavailable'],
    ] as const) {
      const { fetcher } = fakeFetch({ [base]: [{ status, body: { message: 'internal detail' } }] })
      await expect(createArvoreExecutor(config, fetcher).revoke(ana, grantOf('12'))).rejects.toMatchObject({
        code,
      })
    }
  })

  it('fails with a reason when the platform cannot be reached', async () => {
    const fetcher = (async () => {
      throw new Error('ECONNRESET')
    }) as unknown as typeof fetch
    await expect(createArvoreExecutor(config, fetcher).grant(ana, {})).rejects.toMatchObject({
      code: 'platform_unreachable',
    })
  })

  it('deactivates by the saved account reference without reading the list', async () => {
    const { fetcher, calls } = fakeFetch({
      [`${base}/internal/colmeia/admins/12/deactivate`]: [{ changed: true }],
    })
    expect(await createArvoreExecutor(config, fetcher).revoke(ana, grantOf('12'))).toEqual({
      outcome: 'removed',
    })
    expect(calls).toHaveLength(1)
    expect(headerOf(calls[0], 'x-api-key')).toBe('write-1')
  })

  it('finds the user id by e-mail with the read key when the grant has no reference', async () => {
    const { fetcher, calls } = fakeFetch({
      [`${base}/internal/colmeia/admins/34/deactivate`]: [{ changed: true }],
      [`${base}/internal/colmeia/admins`]: [
        {
          admins: [
            { userId: 11, email: 'other@example.com', name: null },
            { userId: 34, email: ana.workEmail.toUpperCase(), name: 'Ana Prado' },
          ],
        },
      ],
    })
    expect(await createArvoreExecutor(config, fetcher).revoke(ana, grantOf(null))).toEqual({
      outcome: 'removed',
    })
    expect(calls[0]?.init?.method).toBe('GET')
    expect(headerOf(calls[0], 'x-api-key')).toBe('read-1')
    expect(calls[1]?.url).toBe(`${base}/internal/colmeia/admins/34/deactivate`)
    expect(headerOf(calls[1], 'x-api-key')).toBe('write-1')
  })

  it('treats a missing account as already absent', async () => {
    const listed = fakeFetch({ [`${base}/internal/colmeia/admins`]: [{ admins: [] }] })
    expect(await createArvoreExecutor(config, listed.fetcher).revoke(ana, grantOf(null))).toEqual({
      outcome: 'absent',
    })
    expect(listed.calls).toHaveLength(1)
    const unchanged = fakeFetch({ [`${base}/internal/colmeia/admins/12/deactivate`]: [{ changed: false }] })
    expect(await createArvoreExecutor(config, unchanged.fetcher).revoke(ana, grantOf('12'))).toEqual({
      outcome: 'absent',
    })
    const unknown = fakeFetch({ [base]: [{ status: 404 }] })
    expect(await createArvoreExecutor(config, unknown.fetcher).revoke(ana, grantOf('12'))).toEqual({
      outcome: 'absent',
    })
  })

  it('maps a 409 on deactivation to a reason and a failed lookup to another', async () => {
    const conflict = fakeFetch({ [base]: [{ status: 409 }] })
    await expect(
      createArvoreExecutor(config, conflict.fetcher).revoke(ana, grantOf('12')),
    ).rejects.toMatchObject({ code: 'never_left_admin' })
    const lookup = fakeFetch({ [base]: [{ status: 500 }] })
    await expect(
      createArvoreExecutor(config, lookup.fetcher).revoke(ana, grantOf(null)),
    ).rejects.toMatchObject({ code: 'lookup_failed' })
  })

  it('turns on only with the address and the write key', () => {
    expect(arvoreExecutorConfigOf({ ARVORE_API_URL: 'https://platform.example.com/api/' })).toBeNull()
    expect(arvoreExecutorConfigOf({ ARVORE_ADMIN_WRITE_KEY: 'w' })).toBeNull()
    expect(
      arvoreExecutorConfigOf({
        ARVORE_API_URL: 'https://platform.example.com/api/',
        ARVORE_ADMIN_WRITE_KEY: 'w',
      }),
    ).toEqual({ baseUrl: base, writeKey: 'w', readKey: null })
    expect(
      arvoreExecutorConfigOf({
        ARVORE_API_URL: 'https://platform.example.com/api/',
        ARVORE_ADMIN_WRITE_KEY: 'w',
        ARVORE_API_KEY: 'r',
      })?.readKey,
    ).toBe('r')
    expect(() =>
      arvoreExecutorConfigOf({ ARVORE_API_URL: 'http://platform.example.com', ARVORE_ADMIN_WRITE_KEY: 'w' }),
    ).toThrow('https')
  })
})
