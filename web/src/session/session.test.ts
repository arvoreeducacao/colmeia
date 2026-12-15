import { describe, expect, it } from 'vitest'
import { fixtureSession } from './fixture-session.js'
import { createSessionLoader, displayName, hasPeopleOpsAccess, type Session, signOut } from './session.js'

const employee: Session = { ...fixtureSession, roles: ['employee'] }

function respond(status: number, body: unknown = {}): typeof fetch {
  return async () => new Response(JSON.stringify(body), { status })
}

const signal = new AbortController().signal

describe('hasPeopleOpsAccess', () => {
  it('is true for the people team, payroll and admins', () => {
    for (const role of ['people_team', 'payroll', 'admin'] as const) {
      expect(hasPeopleOpsAccess({ ...employee, roles: ['employee', role] })).toBe(true)
    }
  })

  it('is false for an employee', () => {
    expect(hasPeopleOpsAccess(employee)).toBe(false)
  })
})

describe('displayName', () => {
  it('prefers the preferred name', () => {
    expect(displayName(fixtureSession)).toBe('Marta')
  })

  it('falls back to the full name', () => {
    expect(displayName({ ...employee, person: { ...employee.person, preferredName: null } })).toBe(
      'Marta Quintela',
    )
  })
})

describe('createSessionLoader', () => {
  it('reads the person and roles the server sends for the signed-in viewer', async () => {
    let requested = ''
    const fetcher: typeof fetch = async (input) => {
      requested = String(input)
      return new Response(JSON.stringify(employee), { status: 200 })
    }
    await expect(createSessionLoader({ fetcher })(signal)).resolves.toEqual(employee)
    expect(requested).toBe('/api/me')
  })

  it('returns null when the viewer is not signed in', async () => {
    const load = createSessionLoader({ fetcher: respond(401), fallback: () => fixtureSession })
    await expect(load(signal)).resolves.toBeNull()
  })

  it('uses the fallback when the server is not there', async () => {
    const load = createSessionLoader({ fetcher: respond(502), fallback: () => fixtureSession })
    await expect(load(signal)).resolves.toEqual(fixtureSession)
  })

  it('fails without a fallback', async () => {
    const load = createSessionLoader({ fetcher: respond(500) })
    await expect(load(signal)).rejects.toThrow()
  })
})

describe('signOut', () => {
  it('posts to the auth module', async () => {
    let call: { url: string; method?: string } | undefined
    await signOut(async (input, init) => {
      call = { url: String(input), method: init?.method }
      return new Response(null, { status: 204 })
    })
    expect(call).toEqual({ url: '/auth/sign-out', method: 'POST' })
  })
})
