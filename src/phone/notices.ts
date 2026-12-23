import { setTimeout as sleep } from 'node:timers/promises'
import {
  type AwsCredentials,
  sha256Hex,
  signedCallerIdentity,
  taskCredentials,
} from '../accounts/caller-identity.js'
import { httpsBase } from '../accounts/http.js'

export const PHONE_IDENTITY_HEADER = 'x-ferrao-identity'
export const PHONE_BODY_HASH_HEADER = 'x-ferrao-body-sha256'
export const PHONE_NOTICE_TIMEOUT_MS = 5000
export const PHONE_RETRY_DELAYS_MS = [500, 1500] as const

export const HOME_PAGE = '/'
export const PENDING_PAGE = '/decide'
export const TEAM_TIME_OFF_PAGE = '/me/team/time-off'

export const phoneNoticeText = {
  title: 'Algo na Colmeia espera você',
  body: 'Toque para ver o que falta.',
}

export type PhoneNotice = { ref: string; email: string; path: string }

export type PhoneNotifier = (notice: PhoneNotice) => Promise<void>

export type PhoneNotifierOptions = {
  fetcher?: typeof fetch
  credentials?: () => Promise<AwsCredentials>
  pause?: (ms: number) => Promise<unknown>
  log?: (message: string) => void
}

export function phoneNotifierOf(
  env: NodeJS.ProcessEnv,
  baseUrl: string,
  options: PhoneNotifierOptions = {},
): PhoneNotifier | undefined {
  const configured = env.PHONE_NOTICES_URL?.trim()
  if (!configured) return undefined
  const endpoint = httpsBase(configured, 'PHONE_NOTICES_URL')
  const base = baseUrl.replace(/\/+$/, '')
  const fetcher = options.fetcher ?? fetch
  const credentials = options.credentials ?? taskCredentials
  const pause = options.pause ?? sleep
  const log = options.log ?? ((message: string) => console.error(message))

  const post = async (body: string): Promise<number> => {
    const identity = signedCallerIdentity(
      await credentials(),
      [[PHONE_BODY_HASH_HEADER, sha256Hex(body)]],
      new Date(),
    )
    const response = await fetcher(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', [PHONE_IDENTITY_HEADER]: identity },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(PHONE_NOTICE_TIMEOUT_MS),
    })
    return response.status
  }

  return async ({ ref, email, path }) => {
    const body = JSON.stringify({
      id: sha256Hex(ref),
      to: [email.toLowerCase()],
      ...phoneNoticeText,
      url: `${base}${path}`,
    })
    let failure = ''
    for (const delay of [0, ...PHONE_RETRY_DELAYS_MS]) {
      if (delay) await pause(delay)
      try {
        const status = await post(body)
        if (status >= 200 && status < 300) return
        failure = `status ${status}`
        if (status < 500) break
      } catch (error) {
        failure = error instanceof Error ? error.name : 'unknown error'
      }
    }
    log(`phone notice not sent: ${failure}`)
  }
}
