import {
  type AwsCredentials,
  signedCallerIdentity as signedWith,
  taskCredentials,
} from './caller-identity.js'

export type { AwsCredentials } from './caller-identity.js'

export type GoogleFederationConfig = { provider: string; serviceAccount: string }

const EXCHANGE_URL = 'https://sts.googleapis.com/v1/token'
const TOKEN_URL = 'https://oauth2.googleapis.com/token'
const TIMEOUT_MS = 20_000
const DELEGATED_SECONDS = 900

function federationOf(
  env: NodeJS.ProcessEnv,
  names: { provider: string; serviceAccount: string },
): GoogleFederationConfig | null {
  const provider = env[names.provider]
  const serviceAccount = env[names.serviceAccount]
  if (!provider && !serviceAccount) return null
  if (!provider || !serviceAccount)
    throw new Error(`${names.provider} and ${names.serviceAccount} go together`)
  if (
    !/^projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/.test(
      provider,
    )
  )
    throw new Error(`${names.provider} is not a workload identity provider`)
  return { provider, serviceAccount }
}

export const googleFederationOf = (env: NodeJS.ProcessEnv) =>
  federationOf(env, {
    provider: 'GOOGLE_OFFBOARDING_PROVIDER',
    serviceAccount: 'GOOGLE_OFFBOARDING_SERVICE_ACCOUNT',
  })

export const calendarFederationOf = (env: NodeJS.ProcessEnv) =>
  federationOf(env, {
    provider: 'GOOGLE_CALENDAR_PROVIDER',
    serviceAccount: 'GOOGLE_CALENDAR_SERVICE_ACCOUNT',
  })

export const signedCallerIdentity = (credentials: AwsCredentials, audience: string, at: Date): string =>
  signedWith(credentials, [['x-goog-cloud-target-resource', audience]], at)

type Identity = { credentials: () => Promise<AwsCredentials>; now: () => Date }

async function post<T>(
  fetcher: typeof fetch,
  step: string,
  url: string,
  body: Record<string, unknown> | URLSearchParams,
  token?: string,
): Promise<T> {
  const form = body instanceof URLSearchParams
  const response = await fetcher(url, {
    method: 'POST',
    headers: {
      'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: form ? body : JSON.stringify(body),
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`google ${step} failed with status ${response.status}`)
  return (await response.json()) as T
}

async function exchangedToken(
  config: GoogleFederationConfig,
  fetcher: typeof fetch,
  identity: Identity,
): Promise<string> {
  const audience = `//iam.googleapis.com/${config.provider}`
  const exchanged = await post<{ access_token?: string }>(fetcher, 'token exchange', EXCHANGE_URL, {
    grantType: 'urn:ietf:params:oauth:grant-type:token-exchange',
    audience,
    scope: 'https://www.googleapis.com/auth/cloud-platform',
    requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
    subjectTokenType: 'urn:ietf:params:aws:token-type:aws4_request',
    subjectToken: signedCallerIdentity(await identity.credentials(), audience, identity.now()),
  })
  if (!exchanged.access_token) throw new Error('google token exchange returned no token')
  return exchanged.access_token
}

const serviceAccountUrl = (config: GoogleFederationConfig, action: string) =>
  `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(config.serviceAccount)}:${action}`

export function federatedGoogleToken(
  config: GoogleFederationConfig,
  scope: string,
  fetcher: typeof fetch = fetch,
  credentials: () => Promise<AwsCredentials> = taskCredentials,
  now: () => Date = () => new Date(),
): () => Promise<string> {
  return async () => {
    const token = await exchangedToken(config, fetcher, { credentials, now })
    const issued = await post<{ accessToken?: string }>(
      fetcher,
      'service account token',
      serviceAccountUrl(config, 'generateAccessToken'),
      { scope: [scope], lifetime: '300s' },
      token,
    )
    if (!issued.accessToken) throw new Error('google service account token is missing')
    return issued.accessToken
  }
}

export function delegatedGoogleTokens(
  config: GoogleFederationConfig,
  fetcher: typeof fetch = fetch,
  credentials: () => Promise<AwsCredentials> = taskCredentials,
  now: () => Date = () => new Date(),
): (subject: string, scope: string) => Promise<string> {
  const cache = new Map<string, { token: string; expiresAt: number }>()
  return async (subject, scope) => {
    const cacheKey = `${subject} ${scope}`
    const at = now().getTime()
    const cached = cache.get(cacheKey)
    if (cached && cached.expiresAt > at + 60_000) return cached.token
    const issuedAt = Math.floor(at / 1000)
    const signed = await post<{ signedJwt?: string }>(
      fetcher,
      'delegation signature',
      serviceAccountUrl(config, 'signJwt'),
      {
        payload: JSON.stringify({
          iss: config.serviceAccount,
          sub: subject,
          scope,
          aud: TOKEN_URL,
          iat: issuedAt,
          exp: issuedAt + DELEGATED_SECONDS,
        }),
      },
      await exchangedToken(config, fetcher, { credentials, now }),
    )
    if (!signed.signedJwt) throw new Error('google delegation signature is missing')
    const issued = await post<{ access_token?: string; expires_in?: number }>(
      fetcher,
      'delegated token',
      TOKEN_URL,
      new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: signed.signedJwt,
      }),
    )
    if (!issued.access_token) throw new Error('google delegated token is missing')
    cache.set(cacheKey, {
      token: issued.access_token,
      expiresAt: at + (issued.expires_in ?? DELEGATED_SECONDS) * 1000,
    })
    return issued.access_token
  }
}
