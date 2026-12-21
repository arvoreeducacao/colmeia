import { createHash, createHmac } from 'node:crypto'
import { STSClient } from '@aws-sdk/client-sts'

export type AwsCredentials = { accessKeyId: string; secretAccessKey: string; sessionToken?: string }

export type SignedHeader = [name: string, value: string]

const CALLER_REGION = 'us-east-1'
const CALLER_HOST = `sts.${CALLER_REGION}.amazonaws.com`
const CALLER_QUERY = 'Action=GetCallerIdentity&Version=2011-06-15'

export const sha256Hex = (value: string) => createHash('sha256').update(value).digest('hex')
const hmac = (key: string | Buffer, value: string) => createHmac('sha256', key).update(value).digest()

export function signedCallerIdentity(
  credentials: AwsCredentials,
  extra: readonly SignedHeader[],
  at: Date,
): string {
  const stamp = at.toISOString().replace(/[-:]|\.\d{3}/g, '')
  const day = stamp.slice(0, 8)
  const headers: SignedHeader[] = [
    ['host', CALLER_HOST],
    ['x-amz-date', stamp],
    ...(credentials.sessionToken ? [['x-amz-security-token', credentials.sessionToken] as SignedHeader] : []),
    ...extra.map(([name, value]): SignedHeader => [name.toLowerCase(), value.trim()]),
  ].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const names = headers.map(([name]) => name).join(';')
  const canonical = [
    'POST',
    '/',
    CALLER_QUERY,
    ...headers.map(([name, value]) => `${name}:${value}`),
    '',
    names,
    sha256Hex(''),
  ].join('\n')
  const scope = `${day}/${CALLER_REGION}/sts/aws4_request`
  const signingKey = [CALLER_REGION, 'sts', 'aws4_request'].reduce<Buffer>(
    (key, part) => hmac(key, part),
    hmac(`AWS4${credentials.secretAccessKey}`, day),
  )
  const signature = hmac(
    signingKey,
    ['AWS4-HMAC-SHA256', stamp, scope, sha256Hex(canonical)].join('\n'),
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

let stsClient: STSClient | undefined

export const taskCredentials = (): Promise<AwsCredentials> => {
  stsClient ??= new STSClient({ region: CALLER_REGION })
  return stsClient.config.credentials()
}
