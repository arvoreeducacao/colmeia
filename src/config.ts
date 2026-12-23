import { z } from 'zod'
import { type GoogleConfig, loadGoogleConfig } from './auth/google.js'
import { type Role, roleSchema } from './core/types.js'

export type GrantedRole = Exclude<Role, 'employee'>

const configSchema = z.object({
  port: z.coerce.number().int().positive().default(3000),
  databaseUrl: z.string().min(1).optional(),
  baseUrl: z.url().default('http://localhost:3000'),
  sessionSecret: z.string().min(32).optional(),
})

export type Config = z.infer<typeof configSchema> & {
  google: GoogleConfig
  roleGrants: Record<string, GrantedRole[]>
  earlyAccess?: ReadonlySet<string>
}

export function parseRoleGrants(value: string | undefined): Record<string, GrantedRole[]> {
  const grants: Record<string, GrantedRole[]> = {}
  for (const entry of (value ?? '').split(',')) {
    const [rawEmail, rawRole] = entry.split(':').map((part) => part.trim().toLowerCase())
    const role = roleSchema.exclude(['employee', 'listening_recipient']).safeParse(rawRole)
    if (!rawEmail || !role.success) continue
    grants[rawEmail] = [...new Set([...(grants[rawEmail] ?? []), role.data])]
  }
  return grants
}

export function parseEarlyAccess(value: string | undefined): ReadonlySet<string> | undefined {
  if (!value?.trim()) return undefined
  return new Set(
    value
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  )
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const base = configSchema.parse({
    port: env.PORT,
    databaseUrl: env.DATABASE_URL,
    baseUrl: env.BASE_URL,
    sessionSecret: env.SESSION_SECRET,
  })
  return {
    ...base,
    google: loadGoogleConfig(env),
    roleGrants: parseRoleGrants(env.ROLE_GRANTS),
    earlyAccess: parseEarlyAccess(env.EARLY_ACCESS_EMAILS),
  }
}
