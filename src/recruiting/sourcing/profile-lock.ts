import { linkedInProfile } from './linkedin.js'

export type LockedProfile = { name: string; profileUrl: string }

export type ProfileLock = {
  profiles: readonly LockedProfile[]
  allows(profileUrl: string | null): boolean
}

const keyOf = (url: string): string | null => linkedInProfile(url)?.toLowerCase() ?? null

export function profileLockOf(raw: string | undefined): ProfileLock | null {
  if (raw === undefined) return null
  const profiles = new Map<string, LockedProfile>()
  for (const [index, entry] of raw.split(',').entries()) {
    if (!entry.trim()) continue
    const [name = '', url = '', ...rest] = entry.split('|').map((part) => part.trim())
    const profileUrl = linkedInProfile(url)
    if (!name || !profileUrl || profileUrl.endsWith('/in/') || rest.length > 0)
      throw new Error(`SOURCING_ONLY_PROFILES: entry ${index + 1} is not "Name|LinkedIn profile URL"`)
    profiles.set(profileUrl.toLowerCase(), { name, profileUrl })
  }
  if (profiles.size === 0) throw new Error('SOURCING_ONLY_PROFILES is set and lists nobody')
  return {
    profiles: [...profiles.values()],
    allows(profileUrl) {
      const key = profileUrl ? keyOf(profileUrl) : null
      return key !== null && profiles.has(key)
    },
  }
}
