import { describe, expect, it } from 'vitest'
import { sha256Hex, signedCallerIdentity } from './caller-identity.js'

const credentials = { accessKeyId: 'example-id', secretAccessKey: 'example-value', sessionToken: 'session' }
const at = new Date('2026-12-15T15:00:00.000Z')

type Signed = { url: string; method: string; headers: { key: string; value: string }[] }

const read = (encoded: string) => JSON.parse(decodeURIComponent(encoded)) as Signed
const header = (signed: Signed, key: string) => signed.headers.find((item) => item.key === key)?.value

describe('signed caller identity', () => {
  it('signs the body hash header exactly like the AWS SDK signer', () => {
    const bodyHash = sha256Hex('1')
    const signed = read(signedCallerIdentity(credentials, [['x-colmeia-body-sha256', bodyHash]], at))
    expect(signed.method).toBe('POST')
    expect(signed.url).toBe('https://sts.us-east-1.amazonaws.com?Action=GetCallerIdentity&Version=2011-06-15')
    expect(signed.headers.map((item) => item.key)).toEqual([
      'host',
      'x-amz-date',
      'x-amz-security-token',
      'x-colmeia-body-sha256',
      'Authorization',
    ])
    expect(header(signed, 'x-colmeia-body-sha256')).toBe(bodyHash)
    expect(header(signed, 'Authorization')).toBe(
      'AWS4-HMAC-SHA256 Credential=example-id/20261215/us-east-1/sts/aws4_request, SignedHeaders=host;x-amz-date;x-amz-security-token;x-colmeia-body-sha256, Signature=4f91235910b600a2ac62bed58fa4d87fa79f7b5c79776389ec6b0bdf47e1fdc5',
    )
  })

  it('gives the same signature as the SDK for the Google audience header', () => {
    const audience =
      '//iam.googleapis.com/projects/1/locations/global/workloadIdentityPools/pool/providers/aws'
    const signed = read(signedCallerIdentity(credentials, [['x-goog-cloud-target-resource', audience]], at))
    expect(header(signed, 'Authorization')).toMatch(
      /SignedHeaders=host;x-amz-date;x-amz-security-token;x-goog-cloud-target-resource, Signature=e8bfd1c5cc7ef608fa69f13ab135f7c488d47cc143b7337e7d433172d3e24285$/,
    )
  })

  it('leaves the session token out when there is none and never carries the secret', () => {
    const encoded = signedCallerIdentity(
      { accessKeyId: 'example-id', secretAccessKey: 'example-value' },
      [['X-Colmeia-Body-Sha256', sha256Hex('')]],
      at,
    )
    const signed = read(encoded)
    expect(header(signed, 'x-amz-security-token')).toBeUndefined()
    expect(header(signed, 'Authorization')).toContain('SignedHeaders=host;x-amz-date;x-colmeia-body-sha256,')
    expect(decodeURIComponent(encoded)).not.toContain('example-value')
  })
})
