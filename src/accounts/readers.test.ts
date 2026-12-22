import { generateKeyPairSync } from 'node:crypto'
import type { ListUsersCommand } from '@aws-sdk/client-identitystore'
import { describe, expect, it } from 'vitest'
import { accountOf, createAwsReader } from './aws.js'
import { loadAccountsConfig } from './config.js'
import { createGitHubReader } from './github.js'
import { createGoogleReader, DIRECTORY_SCOPE } from './google.js'
import { readersOf } from './index.js'
import { createSlackReader } from './slack.js'

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()

type Call = { url: string; init?: RequestInit }

function fakeFetch(answers: Record<string, unknown[]>) {
  const calls: Call[] = []
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    const key = Object.keys(answers).find((prefix) => url.startsWith(prefix))
    const body = key ? answers[key]?.shift() : undefined
    if (body === undefined) return new Response('{}', { status: 404 })
    if (typeof body === 'number') return new Response('{}', { status: body })
    return Response.json(body)
  }) as typeof fetch
  return { fetcher, calls }
}

describe('google reader', () => {
  it('reads every page of the directory as the admin, read only', async () => {
    const { fetcher, calls } = fakeFetch({
      'https://oauth2.googleapis.com/token': [{ access_token: 'ya29', expires_in: 3600 }],
      'https://admin.googleapis.com/admin/directory/v1/users': [
        {
          nextPageToken: 'n1',
          users: [
            {
              id: '1',
              primaryEmail: 'ana@example.com',
              aliases: ['ana.prado@example.com'],
              name: { fullName: 'Ana Prado' },
              thumbnailPhotoUrl: 'https://lh3.googleusercontent.com/a/ana-photo',
              creationTime: '2026-12-01T12:00:00.000Z',
              organizations: [{ title: 'Antigo' }, { title: 'Analista', primary: true }],
            },
          ],
        },
        { users: [{ id: '2', primaryEmail: 'old@example.com', suspended: true }] },
      ],
    })
    const reader = createGoogleReader(
      {
        key: { client_email: 'reader@example.iam.gserviceaccount.com', private_key: pem },
        admin: 'admin@example.com',
        customer: 'my_customer',
      },
      fetcher,
    )
    expect(await reader.read()).toEqual([
      {
        id: '1',
        emails: ['ana@example.com', 'ana.prado@example.com'],
        name: 'Ana Prado',
        login: null,
        active: true,
        photoUrl: 'https://lh3.googleusercontent.com/a/ana-photo',
        title: 'Analista',
        createdAt: '2026-12-01T12:00:00.000Z',
      },
      {
        id: '2',
        emails: ['old@example.com'],
        name: null,
        login: null,
        active: false,
        photoUrl: null,
        title: null,
        createdAt: null,
      },
    ])
    const assertion = new URLSearchParams(String(calls[0]?.init?.body)).get('assertion') ?? ''
    const claims = JSON.parse(Buffer.from(assertion.split('.')[1] ?? '', 'base64url').toString())
    expect(claims).toMatchObject({ sub: 'admin@example.com', scope: DIRECTORY_SCOPE })
    expect(calls[2]?.url).toContain('pageToken=n1')
    expect(decodeURIComponent(calls[1]?.url ?? '')).toContain('thumbnailPhotoUrl')
    expect(calls.slice(1).every((call) => call.init?.method === undefined)).toBe(true)
  })

  it('fails with the status when the scope is not delegated', async () => {
    const { fetcher } = fakeFetch({ 'https://oauth2.googleapis.com/token': [401] })
    const reader = createGoogleReader(
      {
        key: { client_email: 'reader@example.iam.gserviceaccount.com', private_key: pem },
        admin: 'admin@example.com',
        customer: 'my_customer',
      },
      fetcher,
    )
    await expect(reader.read()).rejects.toThrow('google token failed with status 401')
  })
})

describe('slack reader', () => {
  it('reads people and leaves bots out', async () => {
    const { fetcher, calls } = fakeFetch({
      'https://slack.com/api/users.list': [
        {
          ok: true,
          members: [
            {
              id: 'U1',
              name: 'ana',
              is_restricted: true,
              profile: { email: 'ana@example.com', real_name: 'Ana Prado', title: 'Consultora' },
            },
            { id: 'U2', name: 'bot', is_bot: true },
            { id: 'USLACKBOT', name: 'slackbot' },
          ],
          response_metadata: { next_cursor: 'c2' },
        },
        { ok: true, members: [{ id: 'U3', name: 'old', deleted: true, profile: {} }] },
      ],
    })
    expect(await createSlackReader('xoxb-test', fetcher).read()).toEqual([
      {
        id: 'U1',
        emails: ['ana@example.com'],
        name: 'Ana Prado',
        login: 'ana',
        active: true,
        title: 'Consultora',
        guest: true,
      },
      { id: 'U3', emails: [], name: null, login: 'old', active: false, title: null, guest: false },
    ])
    expect(String(calls[1]?.init?.body)).toContain('cursor=c2')
  })
})

describe('github reader', () => {
  const page = (nodes: object[], next: string | null) => ({
    data: {
      organization: {
        membersWithRole: { pageInfo: { hasNextPage: next !== null, endCursor: next }, nodes },
      },
    },
  })

  it('reads the org members with a token', async () => {
    const { fetcher, calls } = fakeFetch({
      'https://api.github.com/graphql': [
        page(
          [
            {
              databaseId: 7,
              login: 'anap',
              name: 'Ana Prado',
              email: null,
              organizationVerifiedDomainEmails: ['ana@example.com'],
            },
          ],
          'x1',
        ),
        page(
          [
            {
              databaseId: 8,
              login: 'bt',
              name: null,
              email: 'bt@example.org',
              organizationVerifiedDomainEmails: [],
            },
          ],
          null,
        ),
      ],
    })
    const reader = createGitHubReader({ org: 'acme', auth: { kind: 'token', token: 'ghp' } }, fetcher)
    expect(await reader.read()).toEqual([
      { id: '7', emails: ['ana@example.com'], name: 'Ana Prado', login: 'anap', active: true },
      { id: '8', emails: ['bt@example.org'], name: null, login: 'bt', active: true },
    ])
    expect(JSON.parse(String(calls[1]?.init?.body)).variables).toEqual({ org: 'acme', after: 'x1' })
  })

  it('asks a GitHub App installation for a members read token only', async () => {
    const { fetcher, calls } = fakeFetch({
      'https://api.github.com/orgs/acme/installation': [{ id: 42 }],
      'https://api.github.com/app/installations/42/access_tokens': [{ token: 'ghs' }],
      'https://api.github.com/graphql': [page([], null)],
    })
    const reader = createGitHubReader(
      { org: 'acme', auth: { kind: 'app', appId: '99', privateKey: pem } },
      fetcher,
    )
    expect(await reader.read()).toEqual([])
    expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({ permissions: { members: 'read' } })
    expect(new Headers(calls[2]?.init?.headers).get('authorization')).toBe('Bearer ghs')
  })
})

describe('aws reader', () => {
  it('lists every identity store user and reads disabled ones as inactive', async () => {
    const sent: unknown[] = []
    const pages = [
      {
        Users: [
          {
            UserId: 'u1',
            IdentityStoreId: 'd-1',
            UserName: 'ana@example.com',
            DisplayName: 'Ana Prado',
            Emails: [{ Value: 'ana.alt@example.com' }, { Value: 'ana@example.com', Primary: true }],
          },
        ],
        NextToken: 't2',
      },
      {
        Users: [
          { UserId: 'u2', IdentityStoreId: 'd-1', UserName: 'old@example.com', UserStatus: 'DISABLED' },
        ],
      },
    ]
    const reader = createAwsReader(
      { identityStoreId: 'd-1', region: 'us-east-1', roleArn: null },
      {
        send: (async (command: ListUsersCommand) => {
          sent.push(command.input)
          return pages.shift()
        }) as never,
      },
    )
    expect(await reader.read()).toEqual([
      {
        id: 'u1',
        emails: ['ana@example.com', 'ana.alt@example.com'],
        name: 'Ana Prado',
        login: 'ana@example.com',
        active: true,
      },
      { id: 'u2', emails: ['old@example.com'], name: null, login: 'old@example.com', active: false },
    ])
    expect(sent).toEqual([
      { IdentityStoreId: 'd-1', MaxResults: 100, NextToken: undefined },
      { IdentityStoreId: 'd-1', MaxResults: 100, NextToken: 't2' },
    ])
  })

  it('builds the name from the parts when there is no display name', () => {
    expect(
      accountOf({
        UserId: 'u3',
        IdentityStoreId: 'd-1',
        UserName: 'lia',
        Name: { GivenName: 'Lia', FamilyName: 'Fontes' },
      }).name,
    ).toBe('Lia Fontes')
  })
})

describe('accounts config', () => {
  it('turns on only the readers whose settings are complete', () => {
    const config = loadAccountsConfig({
      SLACK_BOT_TOKEN: 'xoxb-test',
      GOOGLE_SERVICE_ACCOUNT_KEY: JSON.stringify({ client_email: 'a@b', private_key: 'k' }),
      GITHUB_READER_ORG: 'acme',
      AWS_IDENTITY_STORE_ID: 'd-1',
    })
    expect(config.slack).toEqual({ botToken: 'xoxb-test' })
    expect(config.google).toBeNull()
    expect(config.github).toBeNull()
    expect(config.aws).toBeNull()
    expect(config.intervalMs).toBe(3_600_000)
  })

  it('reads the GitHub App key with escaped line breaks and the AWS role', () => {
    const config = loadAccountsConfig({
      GITHUB_READER_ORG: 'acme',
      GITHUB_READER_APP_ID: '99',
      GITHUB_READER_PRIVATE_KEY: 'line1\\nline2',
      AWS_IDENTITY_STORE_ID: 'd-1',
      AWS_REGION: 'us-east-1',
      AWS_IDENTITY_READ_ROLE_ARN: 'arn:aws:iam::000000000000:role/reader',
      GOOGLE_SERVICE_ACCOUNT_KEY: JSON.stringify({ client_email: 'a@b', private_key: 'k' }),
      GOOGLE_DIRECTORY_ADMIN: 'admin@example.com',
    })
    expect(config.github?.auth).toEqual({ kind: 'app', appId: '99', privateKey: 'line1\nline2' })
    expect(config.aws).toEqual({
      identityStoreId: 'd-1',
      region: 'us-east-1',
      roleArn: 'arn:aws:iam::000000000000:role/reader',
    })
    expect(config.google?.admin).toBe('admin@example.com')
    expect(config.google?.customer).toBe('my_customer')
  })

  it('reads the Google directory without the stored key when its own identity is on', () => {
    const env = {
      GOOGLE_DIRECTORY_FEDERATED: 'on',
      GOOGLE_DIRECTORY_ADMIN: 'admin@example.com',
      GOOGLE_SERVICE_ACCOUNT_KEY: JSON.stringify({ client_email: 'a@b', private_key: 'k' }),
    }
    const federation = {
      provider: 'projects/1/locations/global/workloadIdentityPools/pool/providers/aws',
      serviceAccount: 'offboarding@example.iam.gserviceaccount.com',
    }
    expect(
      loadAccountsConfig({
        ...env,
        GOOGLE_OFFBOARDING_PROVIDER: federation.provider,
        GOOGLE_OFFBOARDING_SERVICE_ACCOUNT: federation.serviceAccount,
      }).google,
    ).toEqual({ federation, admin: 'admin@example.com', customer: 'my_customer' })
    expect(() => loadAccountsConfig(env)).toThrow('GOOGLE_DIRECTORY_FEDERATED needs')
  })

  it('turns on each added reader only with its own settings', () => {
    expect(readersOf(loadAccountsConfig({})).map((reader) => reader.systemId)).toEqual([])
    const config = loadAccountsConfig({
      ARVORE_API_URL: 'https://platform.example.com/api',
      ARVORE_API_KEY: 'k',
      METABASE_URL: 'https://bi.example.com',
      METABASE_API_KEY: 'k',
      POSTHOG_HOST: 'https://posthog.example.com',
      POSTHOG_PERSONAL_API_KEY: 'k',
      GLITCHTIP_URL: 'https://glitchtip.example.com',
      GLITCHTIP_ORG: 'acme',
      GLITCHTIP_TOKEN: 'k',
      HUBSPOT_ACCESS_TOKEN: 'k',
      CLOUDFLARE_ACCOUNT_ID: 'a',
      CLOUDFLARE_API_TOKEN: 'k',
      CRM_COLMEIA_URL: 'https://crm.example.com',
      CRM_COLMEIA_KEY: 'k',
      PROPOLIS_COLMEIA_URL: 'https://board.example.com',
      POLEN_COLMEIA_KEY: 'k',
    })
    expect(readersOf(config).map((reader) => reader.systemId)).toEqual([
      'arvore',
      'metabase',
      'posthog',
      'glitchtip',
      'hubspot',
      'cloudflare',
      'crm',
    ])
  })

  it('refuses a reading interval under five minutes', () => {
    expect(() => loadAccountsConfig({ ACCOUNT_READ_MINUTES: '1' })).toThrow('ACCOUNT_READ_MINUTES')
  })
})
