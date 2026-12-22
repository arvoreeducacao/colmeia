import { z } from 'zod'
import { calendarFederationOf } from '../accounts/google-federation.js'
import { parseServiceAccountKey } from './vacation-import/sheets-source.js'

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

const timeConfigSchema = z.object({
  timeZone: z.string().min(1).default('America/Sao_Paulo'),
  syncIntervalMinutes: z.coerce.number().int().positive().default(15),
  extraDaysOff: z.array(calendarDate).default([]),
  vacationNoticeDays: z.coerce.number().int().min(0).max(120).default(0),
  punchUrl: z.url().optional(),
  clockSource: z.enum(['colmeia', 'external']).default('external'),
  pontotel: z
    .object({
      baseUrl: z.url(),
      email: z.string().min(1),
      password: z.string().min(1),
      write: z.boolean(),
    })
    .optional(),
  vacationImport: z
    .object({
      source: z.discriminatedUnion('kind', [
        z.object({
          kind: z.literal('sheets'),
          spreadsheetId: z.string().regex(/^[\w-]+$/),
          key: z.object({ client_email: z.string().min(1), private_key: z.string().min(1) }),
        }),
        z.object({
          kind: z.literal('sheets-federated'),
          spreadsheetId: z.string().regex(/^[\w-]+$/),
          federation: z.object({ provider: z.string().min(1), serviceAccount: z.string().min(1) }),
        }),
        z.object({ kind: z.literal('file'), path: z.string().min(1) }),
      ]),
      intervalMinutes: z.coerce.number().int().positive().default(60),
      write: z.boolean(),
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

function vacationImportSource(env: NodeJS.ProcessEnv) {
  const {
    VACATION_SHEET_ID: spreadsheetId,
    VACATION_SHEET_SERVICE_ACCOUNT_KEY: key,
    VACATION_IMPORT_FILE: path,
  } = env
  if (spreadsheetId && path) throw new Error('set VACATION_SHEET_ID or VACATION_IMPORT_FILE, not both')
  if (spreadsheetId && env.VACATION_SHEET_FEDERATED === 'on') {
    const federation = calendarFederationOf(env)
    if (!federation) throw new Error('VACATION_SHEET_FEDERATED needs GOOGLE_CALENDAR_*')
    return { kind: 'sheets-federated' as const, spreadsheetId, federation }
  }
  if (Boolean(spreadsheetId) !== Boolean(key) && !path) {
    throw new Error('VACATION_SHEET_ID and VACATION_SHEET_SERVICE_ACCOUNT_KEY go together')
  }
  if (spreadsheetId && key)
    return { kind: 'sheets' as const, spreadsheetId, key: parseServiceAccountKey(key) }
  if (path) return { kind: 'file' as const, path }
  return undefined
}

export function loadTimeConfig(env: NodeJS.ProcessEnv = process.env): TimeConfig {
  const hasCredentials =
    env.TIME_CLOCK_SOURCE === 'pontotel' && Boolean(env.PONTOTEL_USERNAME && env.PONTOTEL_PASSWORD)
  const vacationSource = vacationImportSource(env)
  return timeConfigSchema.parse({
    timeZone: env.TIME_ZONE || undefined,
    syncIntervalMinutes: env.TIME_CLOCK_SYNC_MINUTES || undefined,
    extraDaysOff: list(env.TIME_EXTRA_DAYS_OFF),
    vacationNoticeDays: env.TIME_OFF_VACATION_NOTICE_DAYS || undefined,
    punchUrl: env.PONTOTEL_PUNCH_URL || undefined,
    clockSource: env.TIME_CLOCK_SOURCE === 'colmeia' ? 'colmeia' : 'external',
    pontotel: hasCredentials
      ? {
          baseUrl: env.PONTOTEL_BASE_URL || defaultPontoTelBaseUrl,
          email: env.PONTOTEL_USERNAME,
          password: env.PONTOTEL_PASSWORD,
          write: env.TIME_CLOCK_IMPORT_WRITE === 'true',
        }
      : undefined,
    vacationImport: vacationSource
      ? {
          source: vacationSource,
          intervalMinutes: env.VACATION_IMPORT_MINUTES || undefined,
          write: env.VACATION_IMPORT_WRITE === 'true',
        }
      : undefined,
  })
}
