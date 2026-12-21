import { S3Client } from '@aws-sdk/client-s3'
import { describe, expect, it } from 'vitest'
import { createS3AudioObjects } from './audio-objects.js'

describe('the audio objects of the compliance bucket', () => {
  it('presigns a PUT that signs the size, the type and the checksum of the ciphertext as headers', async () => {
    const client = new S3Client({
      region: 'us-east-1',
      credentials: { accessKeyId: 'AKIAEXAMPLE', secretAccessKey: 'secret' },
    })
    const objects = createS3AudioObjects('compliance-bucket', client)
    const sha256 = 'ab'.repeat(32)
    const url = new URL(await objects.presignPut('audio/case/a.bin', { size: 1234, sha256, expiresIn: 900 }))
    expect(url.hostname).toMatch(/^compliance-bucket\.s3\./)
    expect(url.pathname).toBe('/audio/case/a.bin')
    expect(url.searchParams.get('X-Amz-Expires')).toBe('900')
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe(
      'content-length;content-type;host;x-amz-checksum-sha256',
    )
    expect(url.searchParams.has('x-amz-checksum-sha256')).toBe(false)
  })
})
