import { GetObjectCommand, type S3Client } from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import type { LessonFiles } from './ports.js'

export const LINK_SECONDS = 3 * 60 * 60

export function createS3LessonFiles(bucket: string, client: S3Client): LessonFiles {
  return {
    link: (key) =>
      getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: LINK_SECONDS }),
    async read(key) {
      const found = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }))
      if (!found.Body) throw new Error('the stored file has no body')
      return found.Body.transformToString('utf-8')
    },
  }
}
