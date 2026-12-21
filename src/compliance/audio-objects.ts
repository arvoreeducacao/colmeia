import type { Readable } from 'node:stream'
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  type S3Client,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'

export const UPLOAD_CONTENT_TYPE = 'application/octet-stream'
export const UPLOAD_CHECKSUM_HEADER = 'x-amz-checksum-sha256'

export type AudioObjects = {
  presignPut(key: string, upload: { size: number; sha256: string; expiresIn: number }): Promise<string>
  head(key: string): Promise<{ size: number; sha256: string | null } | null>
  get(key: string): Promise<Readable>
  remove(key: string): Promise<void>
}

export const uploadChecksumOf = (hex: string) => Buffer.from(hex, 'hex').toString('base64')
const hexOf = (base64: string) => Buffer.from(base64, 'base64').toString('hex')

export function createS3AudioObjects(bucket: string, client: S3Client): AudioObjects {
  return {
    presignPut: (key, upload) =>
      getSignedUrl(
        client,
        new PutObjectCommand({
          Bucket: bucket,
          Key: key,
          ContentLength: upload.size,
          ContentType: UPLOAD_CONTENT_TYPE,
          ChecksumSHA256: uploadChecksumOf(upload.sha256),
        }),
        {
          expiresIn: upload.expiresIn,
          signableHeaders: new Set(['content-length', 'content-type']),
          unhoistableHeaders: new Set([UPLOAD_CHECKSUM_HEADER]),
        },
      ),
    async head(key) {
      try {
        const found = await client.send(
          new HeadObjectCommand({ Bucket: bucket, Key: key, ChecksumMode: 'ENABLED' }),
        )
        return {
          size: found.ContentLength ?? 0,
          sha256: found.ChecksumSHA256 ? hexOf(found.ChecksumSHA256) : null,
        }
      } catch (error) {
        const name = (error as { name?: string }).name
        if (name === 'NotFound' || name === 'NoSuchKey') return null
        throw error
      }
    },
    async get(key) {
      const found = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
      if (!found.Body) throw new Error('the stored audio has no body')
      return found.Body as Readable
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
    },
  }
}
