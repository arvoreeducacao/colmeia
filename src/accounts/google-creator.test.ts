import { describe, expect, it } from 'vitest'
import { ids, person } from '../access/testing.js'
import { loadAccountsConfig } from './config.js'
import { fakeFetch, headerOf } from './fake-fetch.js'
import { googleCreator, splitName } from './google-creator.js'
import { executorsOf } from './index.js'

const federation = {
  provider: 'projects/1/locations/global/workloadIdentityPools/pool/providers/aws',
  serviceAccount: 'creator@example.iam.gserviceaccount.com',
}
const users = 'https://admin.googleapis.com/admin/directory/v1/users'
const arriving = person(ids.ana, 'Ana Lima Souza', { status: 'candidate_hired' })

const creator = (answers: unknown[], recovery: string | null = 'ana.pessoal@example.org') => {
  const { fetcher, calls } = fakeFetch({ [users]: answers })
  const read: string[] = []
  const grant = googleCreator(federation, {
    recoveryEmail: async (personId) => {
      read.push(personId)
      return recovery
    },
    fetcher,
    writeToken: async () => 'write-token',
    password: () => 'random-password',
  })
  return { grant, calls, read }
}

describe('google account creation on arrival', () => {
  it('creates the account with the work e-mail, the personal e-mail as recovery and a password to change', async () => {
    const { grant, calls, read } = creator([{ id: '1180' }])
    expect(await grant(arriving, {})).toEqual({ outcome: 'created', accountRef: '1180' })
    expect(read).toEqual([ids.ana])
    expect(calls[0]?.init?.method).toBe('POST')
    expect(headerOf(calls[0], 'authorization')).toBe('Bearer write-token')
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      primaryEmail: 'ana.lima.souza@example.com',
      name: { givenName: 'Ana', familyName: 'Lima Souza' },
      password: 'random-password',
      changePasswordAtNextLogin: true,
      recoveryEmail: 'ana.pessoal@example.org',
    })
  })

  it('closes the task when the account already exists', async () => {
    const { grant } = creator([{ status: 409 }])
    expect(await grant(arriving, {})).toEqual({
      outcome: 'existing',
      accountRef: 'ana.lima.souza@example.com',
    })
  })

  it('asks for the personal e-mail instead of creating an account nobody can open', async () => {
    for (const recovery of [null, ' ', 'not-an-email', 'ana.lima.souza@example.com', 'ana@example.com']) {
      const { grant, calls } = creator([{ status: 404 }], recovery)
      await expect(grant(arriving, {})).rejects.toMatchObject({ code: 'needs_person' })
      expect(calls.map((call) => call.init?.method ?? 'GET')).toEqual(['GET'])
    }
  })

  it('does not take an alias of another account as the account of the person', async () => {
    const { grant } = creator([{ id: '9', primaryEmail: 'someone.else@example.com' }], null)
    await expect(grant(arriving, {})).rejects.toMatchObject({ code: 'needs_person' })
  })

  it('closes a task without personal e-mail when the account already exists', async () => {
    const { grant, calls } = creator([{ id: '9', primaryEmail: 'Ana.Lima.Souza@example.com' }], null)
    expect(await grant(arriving, {})).toEqual({
      outcome: 'existing',
      accountRef: 'ana.lima.souza@example.com',
    })
    expect(calls[0]?.url).toBe(`${users}/ana.lima.souza%40example.com`)
  })

  it('never creates an account for a person who left', async () => {
    const { grant, calls, read } = creator([{ id: '1' }])
    await expect(grant({ ...arriving, status: 'offboarded' }, {})).rejects.toMatchObject({ code: 'left' })
    expect(calls).toEqual([])
    expect(read).toEqual([])
  })

  it('turns every failure into a reason without the password or the personal e-mail', async () => {
    const cases: [unknown, string][] = [
      [{ status: 403 }, 'key_refused'],
      [{ status: 400 }, 'create_failed'],
    ]
    for (const [answer, code] of cases) {
      const { grant } = creator([answer])
      const failure = await grant(arriving, {}).catch((error: unknown) => error as Error & { code: string })
      expect(failure).toMatchObject({ code })
      expect(failure.message).not.toContain('random-password')
      expect(failure.message).not.toContain('pessoal')
    }
    const noToken = googleCreator(federation, {
      recoveryEmail: async () => 'ana.pessoal@example.org',
      fetcher: fakeFetch({}).fetcher,
      writeToken: async () => {
        throw new Error('exchange failed')
      },
    })
    await expect(noToken(arriving, {})).rejects.toMatchObject({ code: 'write_access_failed' })
    const unreadable = googleCreator(federation, {
      recoveryEmail: async () => {
        throw new Error('denied')
      },
      writeToken: async () => 'write-token',
    })
    await expect(unreadable(arriving, {})).rejects.toMatchObject({ code: 'recovery_unreadable' })
  })

  it('splits a single name into first and last name', () => {
    expect(splitName('Ana')).toEqual({ givenName: 'Ana', familyName: 'Ana' })
    expect(splitName('  Ana   de  Souza ')).toEqual({ givenName: 'Ana', familyName: 'de Souza' })
  })
})

describe('google creation switch', () => {
  const google = {
    GOOGLE_SERVICE_ACCOUNT_KEY: JSON.stringify({ client_email: 'sa@example.com', private_key: 'key' }),
    GOOGLE_DIRECTORY_ADMIN: 'admin@example.com',
    GOOGLE_OFFBOARDING_PROVIDER: federation.provider,
    GOOGLE_OFFBOARDING_SERVICE_ACCOUNT: federation.serviceAccount,
    ACCESS_REVOKE_SYSTEMS: 'google',
  }
  const people = { listPeople: async () => [] }
  const recovery = async () => null

  it('is off by default and keeps the Google executor remove-only', () => {
    const config = loadAccountsConfig(google)
    expect(config.revoke.googleCreate).toBe(false)
    const [executor] = executorsOf(config, people, fetch, recovery)
    expect(executor?.systemId).toBe('google')
    expect(executor?.grant).toBeUndefined()
  })

  it('adds the grant to the Google executor when on', () => {
    const [executor] = executorsOf(
      loadAccountsConfig({ ...google, ACCESS_GOOGLE_CREATE: 'on' }),
      people,
      fetch,
      recovery,
    )
    expect(executor).toMatchObject({ systemId: 'google', removesWholeAccount: true })
    expect(typeof executor?.grant).toBe('function')
  })

  it('refuses to start without the Google removal it builds on', () => {
    expect(() => loadAccountsConfig({ ACCESS_GOOGLE_CREATE: 'on' })).toThrow('ACCESS_GOOGLE_CREATE')
    expect(() =>
      loadAccountsConfig({ ...google, ACCESS_REVOKE_SYSTEMS: '', ACCESS_GOOGLE_CREATE: 'on' }),
    ).toThrow('ACCESS_GOOGLE_CREATE')
  })
})
