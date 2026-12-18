import { arrayBufferOf, fromBase64Url } from './bytes.js'
import { PRF_OUTPUT_LENGTH } from './wrap.js'

export type PrfClientResults = {
  prf?: { enabled?: boolean; results?: { first?: ArrayBuffer | ArrayBufferView } }
}

export const prfExtensionInput = (prfSalt: string) => ({
  prf: { eval: { first: arrayBufferOf(fromBase64Url(prfSalt)) } },
})

export function prfOutputOf(results: PrfClientResults): Uint8Array | null {
  const first = results.prf?.results?.first
  if (!first) return null
  const bytes = ArrayBuffer.isView(first)
    ? new Uint8Array(first.buffer, first.byteOffset, first.byteLength)
    : new Uint8Array(first)
  return bytes.length === PRF_OUTPUT_LENGTH ? new Uint8Array(bytes) : null
}
