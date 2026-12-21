import { describe, expect, it } from 'vitest'
import { createAccountsModule } from './index.js'
import { AccountReadings } from './readings.js'
import type { AccountReader, ExternalAccount } from './types.js'
import { ReadingUnavailable } from './types.js'

const people = [{ id: 'p1', name: 'Ana Prado', preferredName: null, workEmail: 'ana@example.com' }]

const ana: ExternalAccount = {
  id: 'g1',
  emails: ['ana@example.com'],
  name: 'Ana Prado',
  login: null,
  active: true,
}
const shared: ExternalAccount = {
  id: 'g2',
  emails: ['contato@example.com'],
  name: 'Contato',
  login: null,
  active: true,
}

function reader(results: (ExternalAccount[] | Error)[]): AccountReader {
  return {
    systemId: 'google',
    read: async () => {
      const next = results.shift()
      if (!next || next instanceof Error) throw next ?? new Error('no answer')
      return next
    },
  }
}

describe('account readings', () => {
  it('shows every read system, off until its reader answers', async () => {
    const readings = new AccountReadings({
      readers: [reader([[ana, shared]])],
      now: () => new Date('2026-12-15T15:00:00.000Z'),
    })
    expect(readings.view(people).map((item) => [item.id, item.state])).toEqual([
      ['google', 'off'],
      ['github', 'off'],
      ['aws', 'off'],
      ['slack', 'off'],
      ['arvore', 'off'],
      ['metabase', 'off'],
      ['posthog', 'off'],
      ['glitchtip', 'off'],
      ['hubspot', 'off'],
      ['cloudflare', 'off'],
      ['crm', 'off'],
      ['polen', 'off'],
      ['propolis', 'off'],
      ['superautor', 'off'],
      ['dokploy', 'off'],
      ['clickhouse', 'off'],
      ['cloudflare-zero-trust', 'off'],
      ['pritunl', 'off'],
      ['signoz', 'off'],
      ['mysql', 'off'],
      ['onepassword', 'off'],
      ['app-store-connect', 'off'],
      ['google-play', 'off'],
    ])
    await readings.refresh()
    const [google] = readings.view(people)
    expect(google).toMatchObject({
      name: 'Google Workspace',
      state: 'ok',
      readAt: '2026-12-15T15:00:00.000Z',
      accounts: 2,
      strays: [{ label: 'contato@example.com', name: 'Contato', kind: 'service' }],
    })
    expect([...(google?.holders ?? [])]).toEqual(['p1'])
    expect([...(google?.heldAs ?? [])]).toEqual([['p1', [{ account: expect.any(String), by: 'email' }]]])
  })

  it('tells an account of the company from one outside it and from a service login', async () => {
    const readings = new AccountReadings({
      readers: [
        {
          systemId: 'mysql',
          read: async () => [
            { id: 'a', emails: ['caixa@example.com'], name: null, login: null, active: true },
            { id: 'd', emails: ['lia.moura@example.com'], name: 'Lia Moura', login: null, active: true },
            { id: 'e', emails: ['sre-bot@example.com'], name: null, login: null, active: true },
            { id: 'b', emails: ['cliente@school.test'], name: null, login: null, active: true },
            { id: 'c', emails: [], name: null, login: 'etl_reader', active: true },
          ],
        },
      ],
    })
    await readings.refresh()
    const mysql = readings.view(people).find((item) => item.id === 'mysql')
    expect(mysql?.strays.map((stray) => [stray.label, stray.kind])).toEqual([
      ['caixa@example.com', 'service'],
      ['cliente@school.test', 'outside'],
      ['etl_reader', 'service'],
      ['lia.moura@example.com', 'company'],
      ['sre-bot@example.com', 'service'],
    ])
  })

  it('keeps the last good accounts and says the last reading failed', async () => {
    const logged: string[] = []
    const readings = new AccountReadings({
      readers: [reader([[ana], new Error('google users.list failed with status 403')])],
      log: (message) => logged.push(message),
    })
    await readings.refresh()
    await readings.refresh()
    const [google] = readings.view(people)
    expect(google?.state).toBe('failed')
    expect(google?.readAt).not.toBeNull()
    expect([...(google?.holders ?? [])]).toEqual(['p1'])
    expect(logged).toEqual(['account reading of google failed'])
  })

  it('keeps the photo of each active Google account by any of its e-mails', async () => {
    const withPhoto: ExternalAccount = {
      ...ana,
      emails: ['ana@example.com', 'ana.prado@example.com'],
      photoUrl: 'https://lh3.googleusercontent.com/a/ana',
    }
    const suspended: ExternalAccount = {
      ...shared,
      active: false,
      photoUrl: 'https://lh3.googleusercontent.com/a/contact',
    }
    const readings = new AccountReadings({ readers: [reader([[withPhoto, shared, suspended]])] })
    expect(readings.photoUrlOf('ana@example.com')).toBeNull()
    await readings.refresh()
    expect(readings.photoUrlOf('Ana@Example.com')).toBe('https://lh3.googleusercontent.com/a/ana')
    expect(readings.photoUrlOf('ana.prado@example.com')).toBe('https://lh3.googleusercontent.com/a/ana')
    expect(readings.photoUrlOf('contato@example.com')).toBeNull()
    expect(readings.photoUrlOf('nobody@example.com')).toBeNull()
  })

  it('keeps the photos of the last good reading when the next one fails', async () => {
    const withPhoto: ExternalAccount = { ...ana, photoUrl: 'https://lh3.googleusercontent.com/a/ana' }
    const readings = new AccountReadings({
      readers: [reader([[withPhoto], new Error('google users.list failed with status 500')])],
      log: () => undefined,
    })
    await readings.refresh()
    await readings.refresh()
    expect(readings.photoUrlOf('ana@example.com')).toBe('https://lh3.googleusercontent.com/a/ana')
  })

  it('does not start a loop without readers', () => {
    const module = createAccountsModule({
      config: {
        google: null,
        slack: null,
        github: null,
        aws: null,
        arvore: null,
        arvoreExecutor: null,
        metabase: null,
        posthog: null,
        glitchtip: null,
        hubspot: null,
        cloudflare: null,
        internal: {},
        revoke: {
          systems: [],
          google: null,
          googleCreate: false,
          awsDisableFunctionArn: null,
          cloudflareToken: null,
        },
        executorService: null,
        arrivalGrants: false,
        intervalMs: 3_600_000,
      },
    })
    expect(module.start()).toBeUndefined()
  })

  it('drops the accounts of the last reading when the system can no longer be listed, so nothing is left to remove', async () => {
    let available = true
    const readings = new AccountReadings({
      readers: [
        {
          systemId: 'pritunl',
          read: async () => {
            if (!available) throw new ReadingUnavailable('O Pritunl saiu do serviço de acessos.')
            return [{ id: 'o1/u1', emails: ['ana@example.com'], name: null, login: null, active: true }]
          },
        },
      ],
      now: () => new Date('2026-12-15T15:00:00.000Z'),
    })
    await readings.refresh()
    expect(readings.view([]).find((item) => item.id === 'pritunl')).toMatchObject({
      state: 'ok',
      accounts: 1,
    })
    available = false
    await readings.refresh()
    expect(readings.view([]).find((item) => item.id === 'pritunl')).toMatchObject({
      state: 'off',
      readAt: null,
      reason: 'O Pritunl saiu do serviço de acessos.',
      accounts: 0,
      strays: [],
    })
  })
})
