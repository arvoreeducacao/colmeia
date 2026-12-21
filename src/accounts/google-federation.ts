import {
  type AwsCredentials,
  signedCallerIdentity as signedWith,
  taskCredentials,
} from './caller-identity.js'

export type { AwsCredentials } from './caller-identity.js'

export type GoogleFederationConfig = { provider: string; serviceAccount: string }

const EXCHANGE_URL = 'https://sts.googleapis.com/v1/token'
const TIMEOUT_MS = 20_000

export function googleFederationOf(env: NodeJS.ProcessEnv): GoogleFederationConfig | null {
  const { GOOGLE_OFFBOARDING_PROVIDER, GOOGLE_OFFBOARDING_SERVICE_ACCOUNT } = env
  if (!GOOGLE_OFFBOARDING_PROVIDER && !GOOGLE_OFFBOARDING_SERVICE_ACCOUNT) return null
  if (!GOOGLE_OFFBOARDING_PROVIDER || !GOOGLE_OFFBOARDING_SERVICE_ACCOUNT)
    throw new Error('GOOGLE_OFFBOARDING_PROVIDER and GOOGLE_OFFBOARDING_SERVICE_ACCOUNT go together')
  if (
    !/^projects\/\d+\/locations\/global\/workloadIdentityPools\/[a-z0-9-]+\/providers\/[a-z0-9-]+$/.test(
      GOOGLE_OFFBOARDING_PROVIDER,
    )
  )
    throw new Error('GOOGLE_OFFBOARDING_PROVIDER is not a workload identity provider')
  return { provider: GOOGLE_OFFBOARDING_PROVIDER, serviceAccount: GOOGLE_OFFBOARDING_SERVICE_ACCOUNT }
}

export const signedCallerIdentity = (credentials: AwsCredentials, audience: string, at: Date): string =>
  signedWith(credentials, [['x-goog-cloud-target-resource', audience]], at)

export function federatedGoogleToken(
  config: GoogleFederationConfig,
  scope: string,
  fetcher: typeof fetch = fetch,
  credentials: () => Promise<AwsCredentials> = taskCredentials,
  now: () => Date = () => new Date(),
): () => Promise<string> {
  const audience = `//iam.googleapis.com/${config.provider}`
  const post = async (step: string, url: string, body: unknown, token?: string) => {
    const response = await fetcher(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!response.ok) throw new Error(`google ${step} failed with status ${response.status}`)
    return (await response.json()) as { access_token?: string; accessToken?: string }
  }
  return async () => {
    const exchanged = await post('token exchange', EXCHANGE_URL, {
      grantType: 'urn:ietf:params:oauth:grant-type:token-exchange',
      audience,
      scope: 'https://www.googleapis.com/auth/cloud-platform',
      requestedTokenType: 'urn:ietf:params:oauth:token-type:access_token',
      subjectTokenType: 'urn:ietf:params:aws:token-type:aws4_request',
      subjectToken: signedCallerIdentity(await credentials(), audience, now()),
    })
    if (!exchanged.access_token) throw new Error('google token exchange returned no token')
    const issued = await post(
      'service account token',
      `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(config.serviceAccount)}:generateAccessToken`,
      { scope: [scope], lifetime: '300s' },
      exchanged.access_token,
    )
    if (!issued.accessToken) throw new Error('google service account token is missing')
    return issued.accessToken
  }
}
