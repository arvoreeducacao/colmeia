import { z } from 'zod'
import { type GoogleConfig, loadGoogleConfig } from './auth/google.js'

const configSchema = z.object({
  port: z.coerce.number().int().positive().default(3000),
  databaseUrl: z.string().min(1).optional(),
  baseUrl: z.url().default('http://localhost:3000'),
  sessionSecret: z.string().min(32).optional(),
})

export type Config = z.infer<typeof configSchema> & { google: GoogleConfig }

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const base = configSchema.parse({
    port: env.PORT,
    databaseUrl: env.DATABASE_URL,
    baseUrl: env.BASE_URL,
    sessionSecret: env.SESSION_SECRET,
  })
  return { ...base, google: loadGoogleConfig(env) }
}
