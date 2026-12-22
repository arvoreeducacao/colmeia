import { generateKeyPairSync } from 'node:crypto'
import type { InvokeCommand } from '@aws-sdk/client-lambda'
import { describe, expect, it } from 'vitest'
import { ExecutorFailure } from '../access/ports.js'
import { person } from '../access/testing.js'
import { loadAccountsConfig } from './config.js'
import type { ServiceOrder, ServiceOutcome } from './executor-service.js'
import { fakeFetch, headerOf } from './fake-fetch.js'
import { executorsOf } from './index.js'
import { awsRemover, cloudflareRemover, githubRemover, googleRemover, hubspotRemover } from './removers.js'
import { createAccountRevoker } from './revoker.js'
import type { AccountReader, ExternalAccount } from './types.js'

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()

const ana = person('00000000-0000-4000-8000-000000000002', 'Ana Prado', { status: 'offboarded' })
const bia = person('00000000-0000-4000-8000-000000000003', 'Bia Lima')
const federation = {
  provider: 'projects/1/locations/global/workloadIdentityPools/pool/providers/aws',
  serviceAccount: 'offboarding@example.iam.gserviceaccount.com',
}
const people = { listPeople: async () => [ana, bia] }
const grant = {
  id: 'g1',
  personId: ana.id,
  systemId: 'x',
  scope: null,
  source: 'package' as const,
  positionId: null,
  status: 'active' as const,
  grantedAt: '2026-12-01T12:00:00.000Z',
  revokedAt: null,
  accountRef: null,
}
const account = (id: string, emails: string[], extra: Partial<ExternalAccount> = {}): ExternalAccount => ({
  id,
  emails,
  name: null,
  login: null,
  active: true,
  ...extra,
})
const readerOf = (accounts: ExternalAccount[] | Error): AccountReader => ({
  systemId: 'cloudflare',
  read: async () => {
    if (accounts instanceof Error) throw accounts
    return accounts
  },
})

describe('account revoker', () => {
  it('removes only the accounts the board matches to the person', async () => {
    const removed: string[] = []
    const executor = createAccountRevoker(
      {
        reader: readerOf([
          account('a1', [ana.workEmail]),
          account('b1', [bia.workEmail]),
          account('a2', [ana.workEmail, 'ana@example.com']),
          account('x1', ['someone@example.com']),
          account('a3', [ana.workEmail], { active: false }),
        ]),
        remove: async (item) => {
          removed.push(item.id)
          return 'removed'
        },
      },
      people,
    )
    expect(executor.grant).toBeUndefined()
    expect(await executor.revoke(ana, grant)).toEqual({ outcome: 'removed' })
    expect(removed).toEqual(['a1', 'a2'])
  })

  it('does not touch a namesake when the name is shared', async () => {
    const twin = person('00000000-0000-4000-8000-000000000009', 'Ana Prado', {
      workEmail: 'ana.p@example.com',
    })
    const removed: string[] = []
    const executor = createAccountRevoker(
      {
        reader: readerOf([account('t1', [], { name: 'Ana Prado' })]),
        remove: async (item) => {
          removed.push(item.id)
          return 'removed'
        },
      },
      { listPeople: async () => [ana, twin] },
    )
    const failure = await executor.revoke(ana, grant).catch((error: unknown) => error)
    expect((failure as ExecutorFailure).code).toBe('check_by_hand')
    expect(removed).toEqual([])
  })

  it('removes the account of a person whose exit talk already happened', async () => {
    const removed: string[] = []
    const executor = createAccountRevoker(
      {
        reader: readerOf([account('a1', [ana.workEmail])]),
        remove: async (item: ExternalAccount) => {
          removed.push(item.id)
          return 'removed' as const
        },
      },
      { listPeople: async () => [{ ...ana, status: 'active' }, bia] },
    )
    expect(await executor.revoke(ana, grant, { leaving: true })).toEqual({ outcome: 'removed' })
    expect(removed).toEqual(['a1'])
  })

  it('never removes the account of someone who is still in the company', async () => {
    const removed: string[] = []
    const remover = {
      reader: readerOf([account('a1', [ana.workEmail])]),
      remove: async (item: ExternalAccount) => {
        removed.push(item.id)
        return 'removed' as const
      },
    }
    for (const status of ['candidate_hired', 'onboarding', 'active', 'on_leave'] as const) {
      const executor = createAccountRevoker(remover, { listPeople: async () => [{ ...ana, status }, bia] })
      expect(executor.removesWholeAccount).toBe(true)
      const failure = await executor.revoke(ana, grant).catch((error: unknown) => error)
      expect((failure as ExecutorFailure).code).toBe('still_here')
    }
    expect(removed).toEqual([])
  })

  it('removes the account with the work e-mail and leaves a name match with another e-mail to a person', async () => {
    const removed: string[] = []
    const executor = createAccountRevoker(
      {
        reader: readerOf([
          account('a1', [ana.workEmail.toUpperCase()], { name: 'Ana Prado' }),
          account('n1', ['ana.other@example.com'], { name: 'Ana Prado' }),
        ]),
        remove: async (item) => {
          removed.push(item.id)
          return 'removed'
        },
      },
      people,
    )
    const failure = await executor.revoke(ana, grant).catch((error: unknown) => error)
    expect((failure as ExecutorFailure).code).toBe('check_by_hand')
    expect(removed).toEqual(['a1'])
  })

  it('asks for a check by hand when a company account carries only the same name', async () => {
    const domain = ana.workEmail.split('@')[1]
    const removed: string[] = []
    const executor = createAccountRevoker(
      {
        reader: readerOf([account('n1', [`prado.ana@${domain}`], { name: 'Ana Prado' })]),
        remove: async (item) => {
          removed.push(item.id)
          return 'removed'
        },
      },
      people,
    )
    const failure = await executor.revoke(ana, grant).catch((error: unknown) => error)
    expect((failure as ExecutorFailure).code).toBe('check_by_hand')
    expect(removed).toEqual([])
  })

  it.each([
    ['a name without an e-mail', account('n1', [], { name: 'Ana Prado' })],
    ['a login without an e-mail', account('n1', [], { login: 'ana-prado' })],
    ['an alias on an account with another main e-mail', account('n1', ['team@example.com', ana.workEmail])],
  ])('leaves %s to a person, with or without a current namesake', async (_case, found) => {
    const twin = person('00000000-0000-4000-8000-000000000009', 'Ana Prado', {
      workEmail: 'ana.p@example.com',
    })
    const removed: string[] = []
    for (const listed of [
      [ana, bia],
      [ana, bia, twin],
    ]) {
      const executor = createAccountRevoker(
        {
          reader: readerOf(
            [found, account('t1', [twin.workEmail], { name: 'Ana Prado' })].slice(0, listed.length - 1),
          ),
          remove: async (item) => {
            removed.push(item.id)
            return 'removed'
          },
        },
        { listPeople: async () => listed },
      )
      const failure = await executor.revoke(ana, grant).catch((error: unknown) => error)
      expect((failure as ExecutorFailure).code).toBe('check_by_hand')
    }
    expect(removed).toEqual([])
  })

  it('closes as absent when the only match by name has the work e-mail of a current namesake', async () => {
    const twin = person('00000000-0000-4000-8000-000000000009', 'Ana Prado', {
      workEmail: 'ana.p@example.com',
    })
    const executor = createAccountRevoker(
      {
        reader: readerOf([account('t1', [twin.workEmail], { name: 'Ana Prado' })]),
        remove: async () => 'removed',
      },
      { listPeople: async () => [ana, twin] },
    )
    expect(await executor.revoke(ana, grant)).toEqual({ outcome: 'absent' })
  })

  it('does not call a live account absent when a current namesake takes the match', async () => {
    const twin = person('00000000-0000-4000-8000-000000000009', 'Ana Prado', {
      workEmail: 'ana.p@example.com',
    })
    const removed: string[] = []
    const executor = createAccountRevoker(
      {
        reader: readerOf([account('a1', [ana.workEmail]), account('t1', [twin.workEmail])]),
        remove: async (item) => {
          removed.push(item.id)
          return 'removed'
        },
      },
      { listPeople: async () => [ana, twin] },
    )
    const failure = await executor.revoke(ana, grant).catch((error: unknown) => error)
    expect((failure as ExecutorFailure).code).toBe('check_by_hand')
    expect(removed).toEqual([])
  })

  it('reports absent when the person holds no account, and explains a failed reading', async () => {
    const quiet = createAccountRevoker({ reader: readerOf([]), remove: async () => 'removed' }, people)
    expect(await quiet.revoke(ana, grant)).toEqual({ outcome: 'absent' })
    const broken = createAccountRevoker(
      { reader: readerOf(new Error('boom')), remove: async () => 'removed' },
      people,
    )
    const failure = await broken.revoke(ana, grant).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(ExecutorFailure)
    expect((failure as ExecutorFailure).message).toBe('Não deu para ler as contas do Cloudflare.')
  })
})

describe('removers', () => {
  it('suspends the google user with the write scope and never the admin it acts as', async () => {
    const { fetcher, calls } = fakeFetch({
      'https://admin.googleapis.com/admin/directory/v1/users/': [{ id: '1', suspended: true }],
    })
    let fail = false
    const remover = googleRemover(
      {
        key: { client_email: 'sa@example.iam.gserviceaccount.com', private_key: pem },
        admin: 'admin@example.com',
        customer: 'my_customer',
      },
      federation,
      fetcher,
      async () => {
        if (fail) throw new Error('refused')
        return 'ya29'
      },
    )
    expect(await remover.remove(account('1', [ana.workEmail]))).toBe('removed')
    expect(headerOf(calls[0], 'authorization')).toBe('Bearer ya29')
    expect(calls[0]?.url).toBe('https://admin.googleapis.com/admin/directory/v1/users/1')
    expect(calls[0]?.init?.method).toBe('PATCH')
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ suspended: true })
    const failure = await remover.remove(account('2', ['Admin@example.com'])).catch((error: unknown) => error)
    expect((failure as ExecutorFailure).code).toBe('protected_account')
    fail = true
    const refused = await remover.remove(account('1', [ana.workEmail])).catch((error: unknown) => error)
    expect((refused as ExecutorFailure).code).toBe('write_access_failed')
    expect(calls).toHaveLength(1)
  })

  it('removes the github member with a members write token', async () => {
    const { fetcher, calls } = fakeFetch({
      'https://api.github.com/orgs/acme/installation': [{ id: 7 }],
      'https://api.github.com/app/installations/7/access_tokens': [{ token: 'ghs_1' }],
      'https://api.github.com/orgs/acme/members/ana-p': [{ status: 202 }],
    })
    const remover = githubRemover(
      { org: 'acme', auth: { kind: 'app', appId: '1', privateKey: pem } },
      fetcher,
      () => 1_700_000_000_000,
    )
    expect(await remover.remove(account('9', [], { login: 'ana-p' }))).toBe('removed')
    expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({ permissions: { members: 'write' } })
    expect(calls[2]?.init?.method).toBe('DELETE')
    expect(headerOf(calls[2], 'authorization')).toBe('Bearer ghs_1')
    expect(await remover.remove(account('10', []))).toBe('absent')
  })

  it('asks the disable function for the aws user and sends nothing but its id', async () => {
    const sent: InvokeCommand[] = []
    const reply = (body: unknown) => ({ Payload: new TextEncoder().encode(JSON.stringify(body)) })
    const write = {
      send: async (command: InvokeCommand) => {
        sent.push(command)
        const { userId } = JSON.parse(new TextDecoder().decode(command.input.Payload as Uint8Array))
        if (userId === 'gone') return reply({ status: 'absent' })
        if (userId === 'admin') return reply({ status: 'refused' })
        if (userId === 'crash') return { FunctionError: 'Unhandled', Payload: new Uint8Array() }
        if (userId === 'denied') throw Object.assign(new Error('x'), { name: 'AccessDeniedException' })
        return reply({ status: 'removed' })
      },
    }
    const remover = awsRemover(
      {
        identityStoreId: 'd-1',
        region: 'us-east-2',
        disableFunctionArn: 'arn:aws:lambda:us-east-2:0:function:disable',
        readRoleArn: null,
      },
      { read: { send: async () => ({ Users: [] }) } as never, write: write as never },
    )
    expect(await remover.remove(account('u1', []))).toBe('removed')
    expect(sent[0]?.input.FunctionName).toBe('arn:aws:lambda:us-east-2:0:function:disable')
    expect(JSON.parse(new TextDecoder().decode(sent[0]?.input.Payload as Uint8Array))).toEqual({
      userId: 'u1',
    })
    expect(await remover.remove(account('gone', []))).toBe('absent')
    const codeOf = async (id: string) =>
      ((await remover.remove(account(id, [])).catch((error: unknown) => error)) as ExecutorFailure).code
    expect(await codeOf('admin')).toBe('protected_account')
    expect(await codeOf('crash')).toBe('remove_failed')
    expect(await codeOf('denied')).toBe('key_refused')
  })

  it('removes the cloudflare member with the write token, not the reading one', async () => {
    const { fetcher, calls } = fakeFetch({
      'https://api.cloudflare.com/client/v4/accounts/acc/members/m1': [{ success: true }],
      'https://api.cloudflare.com/client/v4/accounts/acc/members/m2': [{ status: 403 }],
    })
    const remover = cloudflareRemover({ accountId: 'acc', token: 'read-1' }, 'write-1', fetcher)
    expect(await remover.remove(account('m1', []))).toBe('removed')
    expect(calls[0]?.init?.method).toBe('DELETE')
    expect(calls[0]?.init?.redirect).toBe('manual')
    expect(headerOf(calls[0], 'authorization')).toBe('Bearer write-1')
    const failure = await remover.remove(account('m2', [])).catch((error: unknown) => error)
    expect((failure as ExecutorFailure).message).toBe(
      'O Cloudflare recusou a permissão de escrita da Colmeia.',
    )
  })

  it('removes the hubspot user and treats a missing one as absent', async () => {
    const { fetcher, calls } = fakeFetch({
      'https://api.hubapi.com/settings/v3/users/5': [{ status: 202 }],
      'https://api.hubapi.com/settings/v3/users/6': [{ status: 500 }],
    })
    const remover = hubspotRemover({ token: 'hs-1' }, fetcher)
    expect(await remover.remove(account('5', []))).toBe('removed')
    expect(calls[0]?.init?.method).toBe('DELETE')
    expect(await remover.remove(account('7', []))).toBe('absent')
    const failure = await remover.remove(account('6', [])).catch((error: unknown) => error)
    expect((failure as ExecutorFailure).code).toBe('remove_failed')
  })
})

describe('revoke config', () => {
  it('turns on only the listed systems that also have their write access', () => {
    const config = loadAccountsConfig({
      ACCESS_REVOKE_SYSTEMS: 'google, github,aws,cloudflare,hubspot',
      GOOGLE_SERVICE_ACCOUNT_KEY: JSON.stringify({ client_email: 'sa@example.com', private_key: pem }),
      GOOGLE_DIRECTORY_ADMIN: 'admin@example.com',
      GOOGLE_OFFBOARDING_PROVIDER: federation.provider,
      GOOGLE_OFFBOARDING_SERVICE_ACCOUNT: federation.serviceAccount,
      GITHUB_READER_ORG: 'acme',
      GITHUB_READER_TOKEN: 'ghp',
      AWS_IDENTITY_STORE_ID: 'd-1',
      AWS_IDENTITY_REGION: 'us-east-2',
      CLOUDFLARE_ACCOUNT_ID: 'acc',
      CLOUDFLARE_API_TOKEN: 'read-1',
      HUBSPOT_ACCESS_TOKEN: 'hs',
    })
    expect(executorsOf(config, people).map((executor) => executor.systemId)).toEqual([
      'google',
      'github',
      'hubspot',
    ])
    expect(executorsOf(config, null)).toEqual([])
    const sharedKeyOnly = loadAccountsConfig({
      ACCESS_REVOKE_SYSTEMS: 'google',
      GOOGLE_SERVICE_ACCOUNT_KEY: JSON.stringify({ client_email: 'sa@example.com', private_key: pem }),
      GOOGLE_DIRECTORY_ADMIN: 'admin@example.com',
    })
    expect(executorsOf(sharedKeyOnly, people)).toEqual([])
    expect(() => loadAccountsConfig({ GOOGLE_OFFBOARDING_PROVIDER: federation.provider })).toThrow(
      'go together',
    )
    const full = loadAccountsConfig({
      ACCESS_REVOKE_SYSTEMS: 'aws,cloudflare',
      AWS_IDENTITY_STORE_ID: 'd-1',
      AWS_IDENTITY_REGION: 'us-east-2',
      AWS_IDENTITY_DISABLE_FUNCTION_ARN: 'arn:aws:lambda:us-east-2:0:function:disable',
      CLOUDFLARE_ACCOUNT_ID: 'acc',
      CLOUDFLARE_API_TOKEN: 'read-1',
      CLOUDFLARE_MEMBERS_WRITE_TOKEN: 'write-1',
    })
    expect(executorsOf(full, people).map((executor) => executor.systemId)).toEqual(['aws', 'cloudflare'])
    expect(executorsOf(loadAccountsConfig({}), people)).toEqual([])
    expect(() => loadAccountsConfig({ ACCESS_REVOKE_SYSTEMS: 'slack' })).toThrow('ACCESS_REVOKE_SYSTEMS')
  })

  it('suspends the Google account through the service when that is on, and never falls back', async () => {
    const env = {
      ACCESS_REVOKE_SYSTEMS: 'google',
      GOOGLE_SERVICE_ACCOUNT_KEY: JSON.stringify({ client_email: 'sa@example.com', private_key: pem }),
      GOOGLE_DIRECTORY_ADMIN: 'admin@example.com',
      GOOGLE_OFFBOARDING_PROVIDER: federation.provider,
      GOOGLE_OFFBOARDING_SERVICE_ACCOUNT: federation.serviceAccount,
      ACCESS_EXECUTOR_URL: 'https://access.example.com',
      INTERNAL_ACCESS_CLIENT_ID: 'id',
      INTERNAL_ACCESS_CLIENT_SECRET: 'secret',
      ACCESS_EXECUTOR_MODE: 'on',
    }
    const user = { id: 'g-ana', primaryEmail: ana.workEmail, name: { fullName: 'Ana Prado' } }
    const run = async (result: ServiceOutcome | Error) => {
      const orders: ServiceOrder[] = []
      const { fetcher, calls } = fakeFetch({
        'https://oauth2.googleapis.com/token': [{ access_token: 'read' }],
        'https://admin.googleapis.com/': [{ users: [user] }],
      })
      const service = {
        systems: async () => [],
        accounts: async () => [],
        order: async (order: ServiceOrder) => {
          orders.push(order)
          if (result instanceof Error) throw result
          return result
        },
      }
      const config = loadAccountsConfig({ ...env, ACCESS_GOOGLE_SUSPEND_BY_SERVICE: 'on' })
      const [executor] = executorsOf(config, people, fetcher, undefined, service)
      const answer = await executor?.revoke(ana, grant).catch((error: unknown) => error)
      expect(calls.filter((call) => call.init?.method === 'PATCH')).toEqual([])
      return { answer, orders }
    }
    const done = await run({ outcome: 'done', detail: null })
    expect(done.answer).toEqual({ outcome: 'removed' })
    expect(done.orders).toEqual([
      {
        action: 'revoke',
        system: 'google',
        email: ana.workEmail.toLowerCase(),
        name: 'Ana Prado',
        scope: null,
        githubLogin: null,
      },
    ])
    expect((await run({ outcome: 'absent', detail: null })).answer).toEqual({ outcome: 'absent' })
    expect((await run({ outcome: 'needs_person', detail: 'Conta protegida.' })).answer).toMatchObject({
      code: 'needs_person',
      message: 'Conta protegida.',
    })
    expect(
      (await run({ outcome: 'needs_person', detail: 'Limite.', reason: 'daily_limit' })).answer,
    ).toMatchObject({ code: 'daily_limit_reached' })
    expect((await run(new ExecutorFailure('service_unreachable', 'down'))).answer).toMatchObject({
      code: 'service_unreachable',
    })
    expect(executorsOf(loadAccountsConfig(env), people).map((executor) => executor.systemId)).toEqual([
      'google',
    ])
    expect(() =>
      loadAccountsConfig({
        ...env,
        ACCESS_EXECUTOR_MODE: 'read',
        ACCESS_GOOGLE_SUSPEND_BY_SERVICE: 'on',
      }),
    ).toThrow('ACCESS_EXECUTOR_MODE on')
  })
})
