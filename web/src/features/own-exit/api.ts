import {
  type OwnAskInput,
  type OwnDoor,
  type OwnExit,
  ownDoorSchema,
  ownExitSchema,
  type RegisterErrorCode,
  registerErrorCodes,
} from '../../../../src/offboarding/register-model.js'
import { fetchJsonOr } from '../../api/fetch-json.js'

export type { OwnAskInput, OwnDoor, OwnExit }

export const ownExitPath = '/api/offboarding/mine'

export type OwnExitProblem = RegisterErrorCode | 'failed'

export class OwnExitError extends Error {
  constructor(readonly code: OwnExitProblem) {
    super(`own exit: ${code}`)
    this.name = 'OwnExitError'
  }
}

export const loadOwnExit = (signal: AbortSignal): Promise<OwnExit> =>
  fetchJsonOr(ownExitPath, ownExitSchema, {
    signal,
    fallback: import.meta.env.DEV ? async () => (await import('./example.js')).exampleOwnExit() : undefined,
  })

export const loadOwnDoor = (signal: AbortSignal): Promise<OwnDoor> =>
  fetchJsonOr(`${ownExitPath}/door`, ownDoorSchema, {
    signal,
    fallback: import.meta.env.DEV ? async () => ({ open: true, asked: false }) : undefined,
  })

async function post(path: string, body: unknown, fetcher: typeof fetch): Promise<OwnExit> {
  const response = await fetcher(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const answer: unknown = await response.json().catch(() => null)
  if (response.ok) return ownExitSchema.parse(answer)
  const code = (answer as { error?: string } | null)?.error
  throw new OwnExitError(registerErrorCodes.find((known) => known === code) ?? 'failed')
}

export const sendOwnExit = (input: OwnAskInput, fetcher: typeof fetch = fetch) =>
  post(ownExitPath, input, fetcher)

export const cancelOwnExit = (fetcher: typeof fetch = fetch) => post(`${ownExitPath}/cancel`, {}, fetcher)
