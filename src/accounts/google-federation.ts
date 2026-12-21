import { createHash, createHmac } from 'node:crypto'
import { STSClient } from '@aws-sdk/client-sts'

export type GoogleFederationConfig = { provider: string; serviceAccount: string }

export type AwsCredentials = { accessKeyId: string; secretAccessKey: string; sessionToken?: string }

const CALLER_REGION = 'us-east-1'
const CALLER_HOST = `sts.${CALLER_REGION}.amazonaws.com`
const CALLER_QUERY = 'Action=GetCallerIdentity&Version=2011-06-15'
const EXCHANGE_URL = 'https://sts.googleapis.com/v1/token'
const TIMEOUT_MS = 20_000

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')
const hmac = (key: string | Buffer, value: string) => createHmac('sha256', key).update(value).digest()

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

export function signedCallerIdentity(credentials: AwsCredentials, audience: string, at: Date): string {
  const stamp = at.toISOString().replace(/[-:]|\.\d{3}/g, '')
  const day = stamp.slice(0, 8)
  const headers: [string, string][] = [
    ['host', CALLER_HOST],
    ['x-amz-date', stamp],
    ...(credentials.sessionToken
      ? [['x-amz-security-token', credentials.sessionToken] as [string, string]]
      : []),
    ['x-goog-cloud-target-resource', audience],
  ]
  const names = headers.map(([name]) => name).join(';')
  const canonical = [
    'POST',
    '/',
    CALLER_QUERY,
    ...headers.map(([name, value]) => `${name}:${value}`),
    '',
    names,
    sha256(''),
  ].join('\n')
  const scope = `${day}/${CALLER_REGION}/sts/aws4_request`
  const signingKey = [CALLER_REGION, 'sts', 'aws4_request'].reduce<Buffer>(
    (key, part) => hmac(key, part),
    hmac(`AWS4${credentials.secretAccessKey}`, day),
  )
  const signature = hmac(
    signingKey,
    ['AWS4-HMAC-SHA256', stamp, scope, sha256(canonical)].join('\n'),
  ).toString('hex')
  const authorization = `AWS4-HMAC-SHA256 Credential=${credentials.accessKeyId}/${scope}, SignedHeaders=${names}, Signature=${signature}`
  return encodeURIComponent(
    JSON.stringify({
      url: `https://${CALLER_HOST}?${CALLER_QUERY}`,
      method: 'POST',
      headers: [...headers, ['Authorization', authorization]].map(([key, value]) => ({ key, value })),
    }),
  )
}

const taskCredentials = () => new STSClient({ region: CALLER_REGION }).config.credentials()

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
