import { z } from 'zod'
import { fetchJson } from '../../api/fetch-json.js'

export const invitationSchema = z.object({ referrerName: z.string().min(1) })
export type Invitation = { token: string; referrerName: string }

const tokenPattern = /^[\w-]{16,64}$/

const storageKey = (slug: string) => `colmeia.referral.${slug}`

type Store = Pick<Storage, 'getItem' | 'setItem'>

const session = (): Store | null => {
  try {
    return globalThis.sessionStorage ?? null
  } catch {
    return null
  }
}

export function referralToken(slug: string, search: string, store: Store | null = session()): string | null {
  const fromLink = new URLSearchParams(search).get('ref')
  if (fromLink && tokenPattern.test(fromLink)) {
    try {
      store?.setItem(storageKey(slug), fromLink)
    } catch {
      return fromLink
    }
    return fromLink
  }
  try {
    const stored = store?.getItem(storageKey(slug)) ?? null
    return stored && tokenPattern.test(stored) ? stored : null
  } catch {
    return null
  }
}

export async function loadInvitation(
  token: string | null,
  slug: string,
  example: boolean,
  fetcher: typeof fetch = fetch,
): Promise<Invitation | null> {
  if (!token) return null
  if (example) return { token, referrerName: 'Caio Ferraz' }
  try {
    const path = `/public/recruiting/referrals/${encodeURIComponent(token)}?opening=${encodeURIComponent(slug)}`
    const { referrerName } = await fetchJson(path, invitationSchema, {}, fetcher)
    return { token, referrerName }
  } catch {
    return null
  }
}
