import { inflateRawSync } from 'node:zlib'
import type { Inflate } from './zip.js'

export const inflateRaw: Inflate = async (data, maxLength) =>
  new Uint8Array(inflateRawSync(data, { maxOutputLength: Math.max(1, maxLength) }))
