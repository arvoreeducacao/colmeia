import { z } from 'zod'

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

const timeConfigSchema = z.object({
  timeZone: z.string().min(1).default('America/Sao_Paulo'),
  syncIntervalMinutes: z.coerce.number().int().positive().default(15),
  extraDaysOff: z.array(calendarDate).default([]),
  punchUrl: z.url().optional(),
  pontotel: z
    .object({
      baseUrl: z.url(),
      username: z.string().min(1),
      password: z.string().min(1),
    })
    .optional(),
})

export type TimeConfig = z.infer<typeof timeConfigSchema>

export const defaultPontoTelBaseUrl = 'https://apis.pontotel.com.br/pontotel/api/v4'

const list = (value: string | undefined) =>
  value
    ?.split(',')
    .map((item) => item.trim())
    .filter(Boolean) ?? []

export function loadTimeConfig(env: NodeJS.ProcessEnv = process.env): TimeConfig {
  const hasCredentials = Boolean(env.PONTOTEL_USERNAME && env.PONTOTEL_PASSWORD)
  return timeConfigSchema.parse({
    timeZone: env.TIME_ZONE || undefined,
    syncIntervalMinutes: env.TIME_CLOCK_SYNC_MINUTES || undefined,
    extraDaysOff: list(env.TIME_EXTRA_DAYS_OFF),
    punchUrl: env.PONTOTEL_PUNCH_URL || undefined,
    pontotel: hasCredentials
      ? {
          baseUrl: env.PONTOTEL_BASE_URL || defaultPontoTelBaseUrl,
          username: env.PONTOTEL_USERNAME,
          password: env.PONTOTEL_PASSWORD,
        }
      : undefined,
  })
}
