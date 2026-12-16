export type Inflate = (data: Uint8Array, maxLength: number) => Promise<Uint8Array>

export type ZipEntry = {
  name: string
  directory: boolean
  size: number
  read(): Promise<Uint8Array>
}

export type ZipErrorCode = 'not_zip' | 'encrypted' | 'unsupported' | 'unsafe_path'

export class ZipError extends Error {
  constructor(
    readonly code: ZipErrorCode,
    readonly files: string[] = [],
  ) {
    super(`zip: ${code}`)
  }
}

const endSignature = 0x06054b50
const centralSignature = 0x02014b50
const localSignature = 0x04034b50
const symlinkMode = 0xa000
const fileTypeMask = 0xf000

const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let index = 0; index < 256; index++) {
    let value = index
    for (let bit = 0; bit < 8; bit++) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1
    table[index] = value >>> 0
  }
  return table
})()

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of data) crc = (crcTable[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function findEnd(view: DataView): number {
  const last = view.byteLength - 22
  const first = Math.max(0, last - 0xffff)
  for (let offset = last; offset >= first; offset--) {
    if (view.getUint32(offset, true) === endSignature) return offset
  }
  throw new ZipError('not_zip')
}

export function unsafePath(name: string): boolean {
  if (name.includes('\\') || name.includes('\0') || name.startsWith('/') || /^[a-z]:/i.test(name)) return true
  return name.split('/').some((part) => part === '..' || part === '.')
}

export function readZip(bytes: Uint8Array, inflate: Inflate): ZipEntry[] {
  if (bytes.byteLength < 22) throw new ZipError('not_zip')
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const end = findEnd(view)
  const count = view.getUint16(end + 10, true)
  const directorySize = view.getUint32(end + 12, true)
  const directoryOffset = view.getUint32(end + 16, true)
  if (count === 0xffff || directoryOffset === 0xffffffff) throw new ZipError('unsupported')
  if (directoryOffset + directorySize > end) throw new ZipError('not_zip')
  const decoder = new TextDecoder()
  const entries: ZipEntry[] = []
  let cursor = directoryOffset
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > end || view.getUint32(cursor, true) !== centralSignature) throw new ZipError('not_zip')
    const flags = view.getUint16(cursor + 8, true)
    const method = view.getUint16(cursor + 10, true)
    const checksum = view.getUint32(cursor + 16, true)
    const packedSize = view.getUint32(cursor + 20, true)
    const size = view.getUint32(cursor + 24, true)
    const nameLength = view.getUint16(cursor + 28, true)
    const extraLength = view.getUint16(cursor + 30, true)
    const commentLength = view.getUint16(cursor + 32, true)
    const mode = view.getUint32(cursor + 38, true) >>> 16
    const localOffset = view.getUint32(cursor + 42, true)
    const name = decoder.decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength))
    cursor += 46 + nameLength + extraLength + commentLength
    if (unsafePath(name) || (mode & fileTypeMask) === symlinkMode) throw new ZipError('unsafe_path', [name])
    if (flags & 1) throw new ZipError('encrypted', [name])
    const directory = name.endsWith('/')
    if (!directory && method !== 0 && method !== 8) throw new ZipError('unsupported', [name])
    entries.push({
      name,
      directory,
      size,
      async read() {
        if (localOffset + 30 > bytes.byteLength || view.getUint32(localOffset, true) !== localSignature)
          throw new ZipError('not_zip', [name])
        const start =
          localOffset + 30 + view.getUint16(localOffset + 26, true) + view.getUint16(localOffset + 28, true)
        if (start + packedSize > bytes.byteLength) throw new ZipError('not_zip', [name])
        const packed = bytes.subarray(start, start + packedSize)
        const data = method === 0 ? packed : await inflate(packed, size).catch(() => null)
        if (!data || data.byteLength !== size || crc32(data) !== checksum)
          throw new ZipError('not_zip', [name])
        return data
      },
    })
  }
  return entries
}
