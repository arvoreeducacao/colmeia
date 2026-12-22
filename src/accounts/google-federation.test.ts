import { describe, expect, it } from 'vitest'
import { fakeFetch, headerOf } from './fake-fetch.js'
import {
  calendarFederationOf,
  delegatedGoogleTokens,
  federatedGoogleToken,
  googleFederationOf,
  signedCallerIdentity,
} from './google-federation.js'

const config = {
  provider: 'projects/1/locations/global/workloadIdentityPools/pool/providers/aws',
  serviceAccount: 'offboarding@example.iam.gserviceaccount.com',
}
const credentials = { accessKeyId: 'example-id', secretAccessKey: 'example-value', sessionToken: 'session' }
const at = new Date('2026-12-15T15:00:00.000Z')
const scope = 'https://www.googleapis.com/auth/admin.directory.user'

type Signed = { url: string; method: string; headers: { key: string; value: string }[] }

describe('google federation', () => {
  it('signs the caller identity request for the provider and never sends the secret', () => {
    const audience = `//iam.googleapis.com/${config.provider}`
    const text = decodeURIComponent(signedCallerIdentity(credentials, audience, at))
    const signed = JSON.parse(text) as Signed
    const header = (key: string) => signed.headers.find((item) => item.key === key)?.value
    expect(signed.method).toBe('POST')
    expect(signed.url).toBe('https://sts.us-east-1.amazonaws.com?Action=GetCallerIdentity&Version=2011-06-15')
    expect(header('x-amz-date')).toBe('20261215T150000Z')
    expect(header('x-goog-cloud-target-resource')).toBe(audience)
    expect(header('Authorization')).toMatch(
      /^AWS4-HMAC-SHA256 Credential=example-id\/20261215\/us-east-1\/sts\/aws4_request, SignedHeaders=host;x-amz-date;x-amz-security-token;x-goog-cloud-target-resource, Signature=e8bfd1c5cc7ef608fa69f13ab135f7c488d47cc143b7337e7d433172d3e24285$/,
    )
    expect(text).not.toContain(credentials.secretAccessKey)
  })

  it('exchanges the identity and asks a short token of the service account with one scope', async () => {
    const { fetcher, calls } = fakeFetch({
      'https://sts.googleapis.com/v1/token': [{ access_token: 'federated' }],
      'https://iamcredentials.googleapis.com/': [{ accessToken: 'ya29' }],
    })
    const token = federatedGoogleToken(
      config,
      scope,
      fetcher,
      async () => credentials,
      () => at,
    )
    expect(await token()).toBe('ya29')
    expect(JSON.parse(String(calls[0]?.init?.body))).toMatchObject({
      audience: `//iam.googleapis.com/${config.provider}`,
      subjectTokenType: 'urn:ietf:params:aws:token-type:aws4_request',
    })
    expect(decodeURIComponent(calls[1]?.url ?? '')).toBe(
      `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${config.serviceAccount}:generateAccessToken`,
    )
    expect(headerOf(calls[1], 'authorization')).toBe('Bearer federated')
    expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({ scope: [scope], lifetime: '300s' })
  })

  it('acts as one person with one scope without a stored key, and keeps the token until it is about to end', async () => {
    let time = at
    const { fetcher, calls } = fakeFetch({
      'https://sts.googleapis.com/v1/token': [{ access_token: 'federated' }, { access_token: 'federated-2' }],
      'https://iamcredentials.googleapis.com/': [{ signedJwt: 'signed' }, { signedJwt: 'signed-2' }],
      'https://oauth2.googleapis.com/token': [
        { access_token: 'delegated', expires_in: 900 },
        { access_token: 'delegated-2', expires_in: 900 },
      ],
    })
    const token = delegatedGoogleTokens(
      config,
      fetcher,
      async () => credentials,
      () => time,
    )
    const events = 'https://www.googleapis.com/auth/calendar.events.owned'
    expect(await token('ana@example.com', events)).toBe('delegated')
    expect(await token('ana@example.com', events)).toBe('delegated')
    expect(calls).toHaveLength(3)
    expect(decodeURIComponent(calls[1]?.url ?? '')).toBe(
      `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${config.serviceAccount}:signJwt`,
    )
    expect(headerOf(calls[1], 'authorization')).toBe('Bearer federated')
    const { payload } = JSON.parse(String(calls[1]?.init?.body)) as { payload: string }
    const issuedAt = at.getTime() / 1000
    expect(JSON.parse(payload)).toEqual({
      iss: config.serviceAccount,
      sub: 'ana@example.com',
      scope: events,
      aud: 'https://oauth2.googleapis.com/token',
      iat: issuedAt,
      exp: issuedAt + 900,
    })
    expect(String(calls[2]?.init?.body)).toContain('assertion=signed')
    time = new Date(at.getTime() + 15 * 60_000)
    expect(await token('ana@example.com', events)).toBe('delegated-2')
  })

  it('reads the calendar identity from its own settings', () => {
    const env = {
      GOOGLE_CALENDAR_PROVIDER: config.provider,
      GOOGLE_CALENDAR_SERVICE_ACCOUNT: config.serviceAccount,
    }
    expect(calendarFederationOf(env)).toEqual(config)
    expect(googleFederationOf(env)).toBeNull()
    expect(() => calendarFederationOf({ GOOGLE_CALENDAR_PROVIDER: config.provider })).toThrow('go together')
  })

  it('fails when a step refuses', async () => {
    const { fetcher } = fakeFetch({ 'https://sts.googleapis.com/v1/token': [{ status: 403 }] })
    await expect(federatedGoogleToken(config, scope, fetcher, async () => credentials)()).rejects.toThrow(
      'token exchange failed with status 403',
    )
  })

  it('reads the settings only when both are there and well formed', () => {
    expect(googleFederationOf({})).toBeNull()
    expect(
      googleFederationOf({
        GOOGLE_OFFBOARDING_PROVIDER: config.provider,
        GOOGLE_OFFBOARDING_SERVICE_ACCOUNT: config.serviceAccount,
      }),
    ).toEqual(config)
    expect(() =>
      googleFederationOf({
        GOOGLE_OFFBOARDING_PROVIDER: 'pool',
        GOOGLE_OFFBOARDING_SERVICE_ACCOUNT: config.serviceAccount,
      }),
    ).toThrow('is not a workload identity provider')
  })
})
