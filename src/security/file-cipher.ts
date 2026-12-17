import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { Transform, type TransformCallback } from 'node:stream'

export const FILE_CHUNK_BYTES = 1024 * 1024
const MAGIC = Buffer.from('CLF1')
const HEADER_BYTES = MAGIC.length + 4
const TAG_BYTES = 16

export const newFileKey = (): Buffer => randomBytes(32)

const nonceOf = (index: number) => {
  const nonce = Buffer.alloc(12)
  nonce.writeBigUInt64BE(BigInt(index), 4)
  return nonce
}

const aadOf = (context: string, index: number, last: boolean) =>
  Buffer.from(`colmeia-file:v1:${context}:${index}:${last ? 'last' : 'more'}`)

function sealChunk(key: Buffer, context: string, index: number, last: boolean, plain: Buffer): Buffer {
  const cipher = createCipheriv('aes-256-gcm', key, nonceOf(index))
  cipher.setAAD(aadOf(context, index, last))
  return Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()])
}

function openChunk(key: Buffer, context: string, index: number, last: boolean, sealed: Buffer): Buffer {
  const decipher = createDecipheriv('aes-256-gcm', key, nonceOf(index))
  decipher.setAAD(aadOf(context, index, last))
  decipher.setAuthTag(sealed.subarray(sealed.length - TAG_BYTES))
  return Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - TAG_BYTES)), decipher.final()])
}

export type FileLayout = { size: number; chunkBytes: number }

const chunkCount = ({ size, chunkBytes }: FileLayout) => Math.max(1, Math.ceil(size / chunkBytes))

const plainBytesOf = (layout: FileLayout, index: number) =>
  index < chunkCount(layout) - 1
    ? layout.chunkBytes
    : layout.size - (chunkCount(layout) - 1) * layout.chunkBytes

export const sealedSizeOf = (layout: FileLayout) =>
  HEADER_BYTES + layout.size + chunkCount(layout) * TAG_BYTES

export class FileEncryptor extends Transform {
  private buffered: Buffer = Buffer.alloc(0)
  private index = 0
  private started = false
  size = 0

  constructor(
    private readonly key: Buffer,
    private readonly context: string,
    readonly chunkBytes = FILE_CHUNK_BYTES,
  ) {
    super()
  }

  private start() {
    if (this.started) return
    this.started = true
    const header = Buffer.alloc(HEADER_BYTES)
    MAGIC.copy(header)
    header.writeUInt32BE(this.chunkBytes, MAGIC.length)
    this.push(header)
  }

  override _transform(data: Buffer, _encoding: BufferEncoding, done: TransformCallback) {
    this.start()
    this.size += data.length
    this.buffered = this.buffered.length ? Buffer.concat([this.buffered, data]) : data
    while (this.buffered.length > this.chunkBytes) {
      this.push(
        sealChunk(this.key, this.context, this.index++, false, this.buffered.subarray(0, this.chunkBytes)),
      )
      this.buffered = this.buffered.subarray(this.chunkBytes)
    }
    done()
  }

  override _flush(done: TransformCallback) {
    this.start()
    this.push(sealChunk(this.key, this.context, this.index++, true, this.buffered))
    this.buffered = Buffer.alloc(0)
    done()
  }
}

export type PlainRange = { start: number; end: number }

export type SealedSpan = { from: number; to: number; firstChunk: number }

export function sealedSpanOf(layout: FileLayout, range: PlainRange): SealedSpan {
  if (range.start < 0 || range.end < range.start || range.end >= Math.max(layout.size, 1)) {
    throw new RangeError('range outside the file')
  }
  const stride = layout.chunkBytes + TAG_BYTES
  const firstChunk = Math.floor(range.start / layout.chunkBytes)
  const lastChunk = Math.floor(range.end / layout.chunkBytes)
  return {
    from: HEADER_BYTES + firstChunk * stride,
    to: HEADER_BYTES + lastChunk * stride + plainBytesOf(layout, lastChunk) + TAG_BYTES - 1,
    firstChunk,
  }
}

export class FileDecryptor extends Transform {
  private buffered: Buffer = Buffer.alloc(0)
  private index: number
  private headerLeft: number
  private skip: number
  private left: number

  constructor(
    private readonly key: Buffer,
    private readonly context: string,
    private readonly layout: FileLayout,
    range: PlainRange | null = null,
  ) {
    super()
    const wanted = range ?? { start: 0, end: Math.max(layout.size - 1, 0) }
    const span = range ? sealedSpanOf(layout, range) : null
    this.index = span?.firstChunk ?? 0
    this.headerLeft = span ? 0 : HEADER_BYTES
    this.skip = wanted.start - this.index * layout.chunkBytes
    this.left = layout.size === 0 ? 0 : wanted.end - wanted.start + 1
  }

  private sealedBytesOf(index: number) {
    return plainBytesOf(this.layout, index) + TAG_BYTES
  }

  override _transform(data: Buffer, _encoding: BufferEncoding, done: TransformCallback) {
    let input = data
    if (this.headerLeft > 0) {
      const header = input.subarray(0, this.headerLeft)
      if (
        this.headerLeft === HEADER_BYTES &&
        header.length >= MAGIC.length &&
        !header.subarray(0, MAGIC.length).equals(MAGIC)
      ) {
        done(new Error('not a sealed file'))
        return
      }
      this.headerLeft -= header.length
      input = input.subarray(header.length)
    }
    this.buffered = this.buffered.length ? Buffer.concat([this.buffered, input]) : input
    try {
      while (this.left > 0 && this.buffered.length >= this.sealedBytesOf(this.index)) {
        const sealedBytes = this.sealedBytesOf(this.index)
        const last = this.index === chunkCount(this.layout) - 1
        const plain = openChunk(
          this.key,
          this.context,
          this.index,
          last,
          this.buffered.subarray(0, sealedBytes),
        )
        this.buffered = this.buffered.subarray(sealedBytes)
        this.index += 1
        const part = plain.subarray(this.skip, this.skip + this.left)
        this.skip = Math.max(0, this.skip - plain.length)
        this.left -= part.length
        if (part.length) this.push(part)
      }
    } catch (error) {
      done(error as Error)
      return
    }
    done()
  }

  override _flush(done: TransformCallback) {
    done(this.left > 0 ? new Error('the sealed file ended early') : undefined)
  }
}
