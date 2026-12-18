import {
  arrayBufferOf,
  fromBase64Url,
  type PrfClientResults,
  prfExtensionInput,
  prfOutputOf,
  randomBytes,
  toBase64Url,
  utf8,
} from '../../../../src/e2e/index.js'

export class PasskeyUnavailableError extends Error {
  constructor() {
    super('this browser cannot keep a device key')
    this.name = 'PasskeyUnavailableError'
  }
}

export class PasskeyCancelledError extends Error {
  constructor() {
    super('the device key request was cancelled')
    this.name = 'PasskeyCancelledError'
  }
}

export type CreatedPasskey = { credentialId: string; prfOutput: Uint8Array }

export const passkeysAvailable = (): boolean =>
  typeof globalThis.PublicKeyCredential !== 'undefined' &&
  typeof globalThis.navigator?.credentials?.create === 'function'

const extensionsOf = (prfSalt: string) =>
  prfExtensionInput(prfSalt) as unknown as AuthenticationExtensionsClientInputs

const resultsOf = (credential: PublicKeyCredential) =>
  credential.getClientExtensionResults() as unknown as PrfClientResults

function asFailure(error: unknown): never {
  if (error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'AbortError'))
    throw new PasskeyCancelledError()
  throw error
}

export async function readPasskeyPrf(
  credentialIds: readonly string[],
  prfSalt: string,
): Promise<CreatedPasskey> {
  let credential: Credential | null
  try {
    credential = await navigator.credentials.get({
      publicKey: {
        challenge: arrayBufferOf(randomBytes(32)),
        allowCredentials: credentialIds.map((id) => ({
          type: 'public-key' as const,
          id: arrayBufferOf(fromBase64Url(id)),
        })),
        userVerification: 'required',
        extensions: extensionsOf(prfSalt),
      },
    })
  } catch (error) {
    return asFailure(error)
  }
  if (!(credential instanceof PublicKeyCredential)) throw new PasskeyUnavailableError()
  const prfOutput = prfOutputOf(resultsOf(credential))
  if (!prfOutput) throw new PasskeyUnavailableError()
  return { credentialId: toBase64Url(new Uint8Array(credential.rawId)), prfOutput }
}

export async function createPasskey(input: {
  prfSalt: string
  userId: string
  userName: string
}): Promise<CreatedPasskey> {
  if (!passkeysAvailable()) throw new PasskeyUnavailableError()
  let credential: Credential | null
  try {
    credential = await navigator.credentials.create({
      publicKey: {
        rp: { name: 'Colmeia' },
        user: {
          id: arrayBufferOf(utf8(input.userId)),
          name: input.userName,
          displayName: input.userName,
        },
        challenge: arrayBufferOf(randomBytes(32)),
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
        extensions: extensionsOf(input.prfSalt),
      },
    })
  } catch (error) {
    return asFailure(error)
  }
  if (!(credential instanceof PublicKeyCredential)) throw new PasskeyUnavailableError()
  const credentialId = toBase64Url(new Uint8Array(credential.rawId))
  const results = resultsOf(credential)
  const immediate = prfOutputOf(results)
  if (immediate) return { credentialId, prfOutput: immediate }
  if (results.prf?.enabled === false || results.prf === undefined) throw new PasskeyUnavailableError()
  return readPasskeyPrf([credentialId], input.prfSalt)
}

export function deviceLabel(userAgent: string): string {
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /OPR\//.test(userAgent)
      ? 'Opera'
      : /Firefox\//.test(userAgent)
        ? 'Firefox'
        : /Chrome\//.test(userAgent)
          ? 'Chrome'
          : /Safari\//.test(userAgent)
            ? 'Safari'
            : 'Navegador'
  const system = /iPhone|iPad/.test(userAgent)
    ? 'iOS'
    : /Android/.test(userAgent)
      ? 'Android'
      : /Mac OS X/.test(userAgent)
        ? 'macOS'
        : /Windows/.test(userAgent)
          ? 'Windows'
          : /Linux/.test(userAgent)
            ? 'Linux'
            : null
  return system ? `${browser} no ${system}` : browser
}

export function createPasskeyFailure(error: unknown): 'cancelled' | 'deviceFailed' {
  return error instanceof PasskeyCancelledError ? 'cancelled' : 'deviceFailed'
}
