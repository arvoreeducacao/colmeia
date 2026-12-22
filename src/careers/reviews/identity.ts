import { emailDomain, IdTokenError, type Jwk, verifyIdToken } from '../../auth/google.js'
import type { SenderIdentity } from './api.js'

export type SenderConfig = { email: string; clientId: string }

const KEYS_URL = 'https://www.googleapis.com/oauth2/v3/certs'
const KEYS_TTL_MS = 10 * 60 * 1000

export function createGoogleSenderIdentity(
  sender: SenderConfig,
  deps: { fetch?: typeof fetch; now?: () => number } = {},
): SenderIdentity {
  const request = deps.fetch ?? fetch
  const now = deps.now ?? Date.now
  let cached: { keys: Jwk[]; at: number } | null = null

  const loadKeys = async (): Promise<Jwk[]> => {
    if (cached && now() - cached.at < KEYS_TTL_MS) return cached.keys
    const response = await request(KEYS_URL)
    if (!response.ok) throw new Error(`google keys answered ${response.status}`)
    const { keys } = (await response.json()) as { keys?: Jwk[] }
    cached = { keys: keys ?? [], at: now() }
    return cached.keys
  }

  return async (token) => {
    if (token.split('.').length !== 3) return false
    try {
      const claims = verifyIdToken(token, {
        keys: await loadKeys(),
        clientId: sender.clientId,
        allowedDomains: [emailDomain(sender.email)],
        nowSeconds: Math.floor(now() / 1000),
      })
      return claims.email?.toLowerCase() === sender.email
    } catch (error) {
      if (error instanceof IdTokenError) return false
      throw error
    }
  }
}
