import { z } from 'zod'
import { accessHeadersOf, fullName, getJson, httpsBase } from './http.js'
import type { AccountReader, ExternalAccount, ReadSystemId } from './types.js'

export const internalUserSystems = ['crm', 'polen', 'propolis', 'superautor'] as const

export type InternalUserSystem = Extract<ReadSystemId, (typeof internalUserSystems)[number]>

export type InternalUsersConfig = { baseUrl: string; apiKey: string; accessHeaders?: Record<string, string> }

const answerSchema = z.object({
  users: z.array(
    z.object({
      id: z.union([z.string(), z.number()]),
      email: z.string().nullish(),
      name: z.string().nullish(),
      active: z.boolean(),
    }),
  ),
})

const envPrefix = (system: InternalUserSystem) => system.toUpperCase()

export function internalUsersConfigOf(
  system: InternalUserSystem,
  env: NodeJS.ProcessEnv,
): InternalUsersConfig | null {
  const urlName = `${envPrefix(system)}_COLMEIA_URL`
  const url = env[urlName]
  const apiKey = env[`${envPrefix(system)}_COLMEIA_KEY`]
  if (!url || !apiKey) return null
  return { baseUrl: httpsBase(url, urlName), apiKey, accessHeaders: accessHeadersOf(env) }
}

export function createInternalUsersReader(
  system: InternalUserSystem,
  config: InternalUsersConfig,
  fetcher: typeof fetch = fetch,
): AccountReader {
  return {
    systemId: system,
    async read() {
      const { data } = await getJson({
        system,
        step: 'users',
        url: `${config.baseUrl}/internal/colmeia/users`,
        headers: { ...config.accessHeaders, 'x-api-key': config.apiKey },
        schema: answerSchema,
        fetcher,
      })
      return data.users.map(
        (user): ExternalAccount => ({
          id: String(user.id),
          emails: user.email ? [user.email] : [],
          name: fullName(user.name),
          login: null,
          active: user.active,
        }),
      )
    },
  }
}
