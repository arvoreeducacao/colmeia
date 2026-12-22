import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  HeadObjectCommand,
  type S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import { uploadedVideoFolder } from './content.js'

export const partBytes = 8 * 1024 * 1024
export const maxVideoBytes = 2 * 1024 * 1024 * 1024
const maxParts = maxVideoBytes / partBytes

const extensions = { 'video/mp4': 'mp4', 'video/webm': 'webm' } as const
export type VideoType = keyof typeof extensions

export type UploadedPart = { number: number; tag: string }

export type VideoStore = {
  open(key: string, type: VideoType): Promise<string>
  part(key: string, uploadId: string, number: number, bytes: Uint8Array): Promise<string>
  finish(key: string, uploadId: string, parts: readonly UploadedPart[]): Promise<void>
  cancel(key: string, uploadId: string): Promise<void>
  exists(key: string): Promise<boolean>
}

export function createS3VideoStore(
  bucket: string,
  encryptionKey: string,
  client: Pick<S3Client, 'send'>,
): VideoStore {
  return {
    async open(key, type) {
      const { UploadId } = await client.send(
        new CreateMultipartUploadCommand({
          Bucket: bucket,
          Key: key,
          ContentType: type,
          ServerSideEncryption: 'aws:kms',
          SSEKMSKeyId: encryptionKey,
        }),
      )
      if (!UploadId) throw new Error('the storage did not open an upload')
      return UploadId
    },
    async part(key, uploadId, number, bytes) {
      const { ETag } = await client.send(
        new UploadPartCommand({
          Bucket: bucket,
          Key: key,
          UploadId: uploadId,
          PartNumber: number,
          Body: bytes,
        }),
      )
      if (!ETag) throw new Error('the storage did not confirm a part')
      return ETag
    },
    async finish(key, uploadId, parts) {
      await client.send(
        new CompleteMultipartUploadCommand({
          Bucket: bucket,
          Key: key,
          UploadId: uploadId,
          IfNoneMatch: '*',
          MultipartUpload: { Parts: parts.map(({ number, tag }) => ({ PartNumber: number, ETag: tag })) },
        }),
      )
    },
    async cancel(key, uploadId) {
      await client.send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId }))
    },
    async exists(key) {
      try {
        await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }))
        return true
      } catch (error) {
        const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode
        if (status === 404 || status === 403) return false
        throw error
      }
    },
  }
}

export function looksLike(type: VideoType, bytes: Uint8Array): boolean {
  if (type === 'video/webm') return [0x1a, 0x45, 0xdf, 0xa3].every((byte, index) => bytes[index] === byte)
  return new TextDecoder('latin1').decode(bytes.subarray(4, 8)) === 'ftyp'
}

const openBody = z.object({
  type: z.enum(['video/mp4', 'video/webm']),
  size: z.number().int().min(1).max(maxVideoBytes),
})
const fileName = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(?:mp4|webm)$/)
const uploadId = z.string().min(1).max(1024)
const partNumber = z.coerce.number().int().min(1).max(maxParts)
const finishBody = z.object({
  uploadId,
  parts: z
    .array(z.object({ number: z.number().int(), tag: z.string().min(1).max(200) }))
    .min(1)
    .max(maxParts)
    .refine((parts) => parts.every((part, index) => part.number === index + 1)),
})
const cancelBody = z.object({ uploadId })

const keyOf = (name: string) => `${uploadedVideoFolder}${name}`
const typeOf = (name: string): VideoType => (name.endsWith('.webm') ? 'video/webm' : 'video/mp4')

export function createVideoUploadRoutes(store: VideoStore | undefined): Hono<AuthEnv> {
  const app = new Hono<AuthEnv>()

  app.use('*', async (c, next) => {
    if (!c.get('viewer').roles.includes('people_team')) return c.json({ error: 'forbidden' }, 403)
    if (!store) return c.json({ error: 'uploads_off' }, 409)
    return next()
  })

  if (!store) {
    app.all('*', (c) => c.json({ error: 'uploads_off' }, 409))
    return app
  }

  app.post('/', async (c) => {
    const input = openBody.safeParse(await c.req.json().catch(() => null))
    if (!input.success) return c.json({ error: 'invalid_video' }, 422)
    const name = `${crypto.randomUUID()}.${extensions[input.data.type]}`
    return c.json({ name, uploadId: await store.open(keyOf(name), input.data.type), partBytes }, 201)
  })

  app.put(
    '/:name/parts/:number',
    bodyLimit({ maxSize: partBytes, onError: (c) => c.json({ error: 'invalid_video' }, 413) }),
    async (c) => {
      const name = fileName.safeParse(c.req.param('name'))
      const number = partNumber.safeParse(c.req.param('number'))
      const upload = uploadId.safeParse(c.req.query('upload'))
      if (!name.success || !number.success || !upload.success) return c.json({ error: 'not_found' }, 404)
      const bytes = new Uint8Array(await c.req.arrayBuffer())
      if (bytes.length === 0 || (number.data === 1 && !looksLike(typeOf(name.data), bytes)))
        return c.json({ error: 'invalid_video' }, 422)
      return c.json({ tag: await store.part(keyOf(name.data), upload.data, number.data, bytes) })
    },
  )

  app.post('/:name/finish', async (c) => {
    const name = fileName.safeParse(c.req.param('name'))
    const input = finishBody.safeParse(await c.req.json().catch(() => null))
    if (!name.success) return c.json({ error: 'not_found' }, 404)
    if (!input.success) return c.json({ error: 'invalid_video' }, 422)
    await store.finish(keyOf(name.data), input.data.uploadId, input.data.parts)
    return c.json({ file: keyOf(name.data) })
  })

  app.post('/:name/cancel', async (c) => {
    const name = fileName.safeParse(c.req.param('name'))
    const input = cancelBody.safeParse(await c.req.json().catch(() => null))
    if (!name.success || !input.success) return c.json({ error: 'not_found' }, 404)
    await store.cancel(keyOf(name.data), input.data.uploadId)
    return c.json({ ok: true })
  })

  return app
}
