import { Readable } from 'node:stream'
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3'

export type ByteSpan = { from: number; to: number }

export type RecordingObjects = {
  put(key: string, body: Readable): Promise<void>
  get(key: string, span?: ByteSpan): Promise<Readable>
  remove(key: string): Promise<void>
}

const PART_BYTES = 8 * 1024 * 1024

type S3Like = Pick<S3Client, 'send'>

export function createS3RecordingObjects(bucket: string, client: S3Like): RecordingObjects {
  return {
    async put(key, body) {
      const created = await client.send(new CreateMultipartUploadCommand({ Bucket: bucket, Key: key }))
      const uploadId = created.UploadId
      if (!uploadId) throw new Error('the storage did not open an upload')
      const parts: { ETag: string; PartNumber: number }[] = []
      const send = async (data: Buffer) => {
        const PartNumber = parts.length + 1
        const uploaded = await client.send(
          new UploadPartCommand({ Bucket: bucket, Key: key, UploadId: uploadId, PartNumber, Body: data }),
        )
        if (!uploaded.ETag) throw new Error('the storage did not confirm a part')
        parts.push({ ETag: uploaded.ETag, PartNumber })
      }
      try {
        let pending: Buffer[] = []
        let pendingBytes = 0
        for await (const chunk of body) {
          const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
          pending.push(data)
          pendingBytes += data.length
          if (pendingBytes >= PART_BYTES) {
            await send(Buffer.concat(pending))
            pending = []
            pendingBytes = 0
          }
        }
        if (pendingBytes > 0 || parts.length === 0) await send(Buffer.concat(pending))
        await client.send(
          new CompleteMultipartUploadCommand({
            Bucket: bucket,
            Key: key,
            UploadId: uploadId,
            MultipartUpload: { Parts: parts },
          }),
        )
      } catch (error) {
        await client
          .send(new AbortMultipartUploadCommand({ Bucket: bucket, Key: key, UploadId: uploadId }))
          .catch(() => undefined)
        throw error
      }
    },
    async get(key, span) {
      const found = await client.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
          Range: span ? `bytes=${span.from}-${span.to}` : undefined,
        }),
      )
      if (!found.Body) throw new Error('the stored recording has no body')
      return found.Body as Readable
    },
    async remove(key) {
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
    },
  }
}

export function createS3Client(region: string): S3Client {
  return new S3Client({ region })
}

export function createMemoryRecordingObjects(): RecordingObjects & { objects: Map<string, Buffer> } {
  const objects = new Map<string, Buffer>()
  return {
    objects,
    async put(key, body) {
      const chunks: Buffer[] = []
      for await (const chunk of body)
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array))
      objects.set(key, Buffer.concat(chunks))
    },
    async get(key, span) {
      const data = objects.get(key)
      if (!data) throw new Error('no such recording')
      return Readable.from([span ? data.subarray(span.from, span.to + 1) : data])
    },
    async remove(key) {
      objects.delete(key)
    },
  }
}
