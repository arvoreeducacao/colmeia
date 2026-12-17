import { randomBytes } from 'node:crypto'
import { Readable } from 'node:stream'
import { buffer } from 'node:stream/consumers'
import { describe, expect, it } from 'vitest'
import { FileDecryptor, FileEncryptor, newFileKey, sealedSizeOf, sealedSpanOf } from './file-cipher.js'

const pieces = (data: Buffer, size: number) => {
  const parts: Buffer[] = []
  for (let offset = 0; offset < data.length; offset += size) parts.push(data.subarray(offset, offset + size))
  return parts
}

async function seal(data: Buffer, key: Buffer, chunkBytes: number) {
  const encryptor = new FileEncryptor(key, 'interview:1', chunkBytes)
  const sealed = await buffer(Readable.from(pieces(data, 7)).pipe(encryptor))
  return { sealed, layout: { size: encryptor.size, chunkBytes } }
}

describe('sealed files', () => {
  it('opens the whole file and hides the plain bytes', async () => {
    const data = randomBytes(1000)
    const key = newFileKey()
    const { sealed, layout } = await seal(data, key, 64)
    expect(sealed.length).toBe(sealedSizeOf(layout))
    expect(sealed.includes(data.subarray(0, 32))).toBe(false)
    const opened = await buffer(
      Readable.from(pieces(sealed, 13)).pipe(new FileDecryptor(key, 'interview:1', layout)),
    )
    expect(opened.equals(data)).toBe(true)
  })

  it('opens any byte range from the chunks that hold it', async () => {
    const data = randomBytes(1000)
    const key = newFileKey()
    const { sealed, layout } = await seal(data, key, 64)
    for (const range of [
      { start: 0, end: 0 },
      { start: 63, end: 64 },
      { start: 100, end: 999 },
      { start: 960, end: 999 },
      { start: 5, end: 700 },
    ]) {
      const span = sealedSpanOf(layout, range)
      const part = sealed.subarray(span.from, span.to + 1)
      const opened = await buffer(
        Readable.from(pieces(part, 50)).pipe(new FileDecryptor(key, 'interview:1', layout, range)),
      )
      expect(opened.equals(data.subarray(range.start, range.end + 1))).toBe(true)
    }
  })

  it('refuses another key, another file and a cut file', async () => {
    const data = randomBytes(300)
    const key = newFileKey()
    const { sealed, layout } = await seal(data, key, 64)
    await expect(
      buffer(Readable.from([sealed]).pipe(new FileDecryptor(newFileKey(), 'interview:1', layout))),
    ).rejects.toThrow()
    await expect(
      buffer(Readable.from([sealed]).pipe(new FileDecryptor(key, 'interview:2', layout))),
    ).rejects.toThrow()
    await expect(
      buffer(
        Readable.from([sealed.subarray(0, sealed.length - 80)]).pipe(
          new FileDecryptor(key, 'interview:1', layout),
        ),
      ),
    ).rejects.toThrow()
  })

  it('seals an empty file', async () => {
    const key = newFileKey()
    const { sealed, layout } = await seal(Buffer.alloc(0), key, 64)
    expect(layout.size).toBe(0)
    const opened = await buffer(Readable.from([sealed]).pipe(new FileDecryptor(key, 'interview:1', layout)))
    expect(opened.length).toBe(0)
  })
})
