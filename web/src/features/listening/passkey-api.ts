import {
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  startAuthentication,
  startRegistration,
} from '@simplewebauthn/browser'
import { z } from 'zod'
import { fetchJson } from '../../api/fetch-json.js'

export const passkeysApi = '/api/passkeys'

export const passkeyStatusSchema = z.object({
  registered: z.boolean(),
  fresh: z.boolean(),
  canRegister: z.boolean(),
  passkeys: z.array(z.object({ id: z.string(), createdAt: z.string() })),
})
export type PasskeyStatus = z.infer<typeof passkeyStatusSchema>

export type PasskeyMode = 'confirm' | 'create' | 'closed'

export const passkeyModeOf = (status: PasskeyStatus): PasskeyMode =>
  status.registered ? 'confirm' : status.canRegister ? 'create' : 'closed'

export const loadPasskeyStatus = (signal: AbortSignal) =>
  fetchJson(`${passkeysApi}/status`, passkeyStatusSchema, { signal })

const post = (path: string, payload?: unknown, fetcher: typeof fetch = fetch) =>
  fetchJson(
    `${passkeysApi}${path}`,
    z.unknown(),
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    },
    fetcher,
  )

export async function createPasskey(fetcher: typeof fetch = fetch): Promise<void> {
  const optionsJSON = (await post(
    '/registration/options',
    undefined,
    fetcher,
  )) as PublicKeyCredentialCreationOptionsJSON
  await post('/registration/verify', await startRegistration({ optionsJSON }), fetcher)
}

export async function confirmWithPasskey(fetcher: typeof fetch = fetch): Promise<void> {
  const optionsJSON = (await post(
    '/authentication/options',
    undefined,
    fetcher,
  )) as PublicKeyCredentialRequestOptionsJSON
  await post('/authentication/verify', await startAuthentication({ optionsJSON }), fetcher)
}

export const cancelledByPerson = (error: unknown) =>
  error instanceof Error && error.name === 'NotAllowedError'
export const isPasskeyRequired = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'passkey_required'
