import { z } from 'zod'
import { personSchema, type Role, roleSchema } from '../../../src/core/types.js'
import { ApiError, fetchJson, SESSION_PATH } from '../api/fetch-json.js'

export const sessionSchema = z.object({
  person: personSchema,
  roles: z.array(roleSchema),
  journey: z.boolean().optional(),
  leads: z.boolean().optional(),
  clock: z.boolean().optional(),
  trainingOnly: z.boolean().optional(),
})
export type Session = z.infer<typeof sessionSchema>

export const sessionPath = SESSION_PATH
export const signOutPath = '/auth/sign-out'

const peopleOpsRoles: readonly Role[] = ['people_team', 'payroll', 'admin']

export function hasPeopleOpsAccess(session: Session): boolean {
  return session.roles.some((role) => peopleOpsRoles.includes(role))
}

export const followsHiring = (session: Session) =>
  session.roles.includes('people_team') || session.roles.includes('admin')

export const leadsSomeone = (session: Session) => session.leads === true

export const usesTimeClock = (session: Session) => session.clock === true

export function displayName(session: Session): string {
  return session.person.preferredName ?? session.person.name
}

export type SessionLoader = (signal: AbortSignal) => Promise<Session | null>

export function createSessionLoader(options: {
  fetcher?: typeof fetch
  fallback?: () => Session | Promise<Session>
}): SessionLoader {
  return async (signal) => {
    try {
      return await fetchJson(sessionPath, sessionSchema, { signal }, options.fetcher)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) return null
      if (options.fallback) return options.fallback()
      throw error
    }
  }
}

export async function signOut(fetcher: typeof fetch = fetch): Promise<void> {
  await fetcher(signOutPath, { method: 'POST', credentials: 'same-origin' })
}
