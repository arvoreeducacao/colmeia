import { z } from 'zod'
import { fetchJsonOr } from '../../api/fetch-json.js'

export const timeApi = '/api/time'

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const range = z.object({ startDate: calendarDate, endDate: calendarDate })

const dayPunch = z.object({ time: z.string(), kind: z.enum(['in', 'out']) })

const clockDay = z.object({
  date: calendarDate,
  workedMinutes: z.number(),
  expectedMinutes: z.number(),
  balanceMinutes: z.number(),
  incomplete: z.boolean(),
  dayOff: z.boolean(),
  punches: z.array(dayPunch),
})
export type ClockDay = z.infer<typeof clockDay>

export const clockSchema = z.object({
  date: calendarDate,
  status: z.enum(['not_started', 'working', 'on_break', 'done']),
  openSince: z.string().nullable(),
  workedMinutes: z.number(),
  punches: z.array(dayPunch),
  week: z.array(clockDay),
  weekBalanceMinutes: z.number(),
  monthBalanceMinutes: z.number(),
  punchUrl: z.string().nullable(),
  connected: z.boolean().default(true),
})
export type Clock = z.infer<typeof clockSchema>

export const monthSchema = z.object({
  personId: z.string(),
  month: z.string(),
  days: z.array(clockDay),
  balanceMinutes: z.number(),
  connected: z.boolean().default(true),
})
export type MonthMirror = z.infer<typeof monthSchema>

const kind = z.enum(['vacation', 'day_off'])
export type TimeOffKind = z.infer<typeof kind>

export const timeOffSchema = z.object({
  id: z.string(),
  personId: z.string(),
  kind,
  status: z.enum(['pending', 'approved', 'declined', 'cancelled']),
  startDate: calendarDate,
  endDate: calendarDate,
  requestedStartDate: calendarDate,
  requestedEndDate: calendarDate,
  sellDays: z.boolean().nullable().optional(),
  thirteenthAdvance: z.boolean().nullable().optional(),
})
export type TimeOffRequest = z.infer<typeof timeOffSchema>

const cltIssue = z.enum(['too_short', 'starts_on_rest', 'starts_before_rest'])
export type CltIssue = z.infer<typeof cltIssue>

export const boardSchema = z.object({
  scope: z.enum(['mine', 'team', 'company']),
  teamId: z.string().nullable(),
  from: calendarDate,
  to: calendarDate,
  dates: z.array(z.object({ date: calendarDate, rest: z.boolean(), holiday: z.boolean() })),
  people: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      teamId: z.string().nullable(),
      items: z.array(
        z.object({
          id: z.string(),
          kind: z.enum(['vacation', 'day_off', 'leave']),
          status: z.enum(['approved', 'pending']),
          startDate: calendarDate,
          endDate: calendarDate,
          days: z.number(),
          belowMinimum: z.boolean(),
        }),
      ),
    }),
  ),
  coverage: z.array(z.object({ date: calendarDate, present: z.number().nullable() })),
  minimum: z.number().nullable(),
  pending: z.array(
    z.object({
      id: z.string(),
      personId: z.string(),
      name: z.string(),
      kind,
      startDate: calendarDate,
      endDate: calendarDate,
      days: z.number(),
      check: z.object({
        minimum: z.number().nullable(),
        lowestPresent: z.number().nullable(),
        shortDays: z.array(z.object({ date: calendarDate, present: z.number() })),
      }),
      cltIssues: z.array(cltIssue),
      suggestion: range.nullable(),
      canDecide: z.boolean(),
      estimatedBalance: z.boolean().default(false),
    }),
  ),
  balancesDue: z.array(
    z.object({
      personId: z.string(),
      name: z.string(),
      remainingDays: z.number(),
      deadline: calendarDate,
      estimated: z.boolean().default(false),
      scheduled: range.nullable(),
    }),
  ),
  stats: z.object({
    approvedInWindow: z.number(),
    pendingToDecide: z.number(),
    balancesDueSoon: z.number(),
    teamSize: z.number(),
  }),
  imported: z.boolean().default(true),
})
export type Board = z.infer<typeof boardSchema>
export type PendingCard = Board['pending'][number]

export const mineSchema = z.object({
  requests: z.array(timeOffSchema),
  periods: z.array(
    z.object({
      acquiredFrom: calendarDate,
      acquiredTo: calendarDate,
      deadline: calendarDate.nullable(),
      preferredBy: calendarDate.nullish(),
      inProgress: z.boolean().default(false),
      estimated: z.boolean().default(false),
      entitledDays: z.number(),
      takenDays: z.number(),
      remainingDays: z.number(),
    }),
  ),
  imported: z.boolean().default(true),
  vacationNoticeDays: z.number().default(0),
})
export type MyTimeOff = z.infer<typeof mineSchema>

const errorSchema = z.object({ error: z.string(), issues: z.array(cltIssue).optional() })
export type TimeOffFailure = z.infer<typeof errorSchema>

export class TimeOffRequestError extends Error {
  constructor(readonly failure: TimeOffFailure) {
    super(failure.error)
  }
}

async function send(path: string, method: 'POST' | 'PUT', payload?: unknown, fetcher: typeof fetch = fetch) {
  const response = await fetcher(`${timeApi}${path}`, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: JSON.stringify(payload ?? {}),
  })
  const body: unknown = await response.json().catch(() => ({}))
  if (!response.ok) {
    const parsed = errorSchema.safeParse(body)
    throw new TimeOffRequestError(parsed.success ? parsed.data : { error: 'unknown' })
  }
  return body
}

type Examples = typeof import('./example-data.js')

function example<T>(pick: (examples: Examples) => T): (() => Promise<T>) | undefined {
  if (!import.meta.env.DEV) return undefined
  return async () => pick(await import('./example-data.js'))
}

export const loadClock = (signal: AbortSignal) =>
  fetchJsonOr(`${timeApi}/me/clock`, clockSchema, { signal, fallback: example((data) => data.clockExample) })

export const loadMonth = (personId: string, month: string) => (signal: AbortSignal) =>
  fetchJsonOr(`${timeApi}/people/${encodeURIComponent(personId)}/month?month=${month}`, monthSchema, {
    signal,
    fallback: example((data) => ({ ...data.monthExample, personId, month })),
  })

export const loadBoard = (query: {
  scope: Board['scope']
  teamId?: string
  from?: string
  days?: number
}) => {
  const params = new URLSearchParams({ scope: query.scope })
  if (query.teamId) params.set('teamId', query.teamId)
  if (query.from) params.set('from', query.from)
  if (query.days) params.set('days', String(query.days))
  return (signal: AbortSignal) =>
    fetchJsonOr(`${timeApi}/time-off/board?${params}`, boardSchema, {
      signal,
      fallback: example((data) => ({ ...data.boardExample, scope: query.scope })),
    })
}

export const loadMine = (signal: AbortSignal) =>
  fetchJsonOr(`${timeApi}/time-off/me`, mineSchema, { signal, fallback: example((data) => data.mineExample) })

export const askTimeOff = (input: {
  kind: TimeOffKind
  startDate: string
  endDate: string
  sellDays?: boolean
  thirteenthAdvance?: boolean
}) => send('/time-off/requests', 'POST', input)

export const approveTimeOff = (id: string, dates?: { startDate: string; endDate: string }) =>
  send(`/time-off/requests/${id}/approve`, 'POST', dates ?? {})

export const declineTimeOff = (id: string) => send(`/time-off/requests/${id}/decline`, 'POST')

export const cancelTimeOff = (id: string) => send(`/time-off/requests/${id}/cancel`, 'POST')

export const exportHref = (from: string, to: string) => `${timeApi}/time-off/export.csv?from=${from}&to=${to}`

export const payrollSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      person: z.object({ id: z.string(), name: z.string() }),
      kind: z.enum(['vacation', 'day_off']),
      startDate: calendarDate,
      endDate: calendarDate,
      days: z.number(),
      sellDays: z.boolean().nullable().default(null),
      thirteenthAdvance: z.boolean().nullable().default(null),
    }),
  ),
})
export type PayrollList = z.infer<typeof payrollSchema>

export const payrollSentSchema = z.object({
  batches: z.array(
    payrollSchema.extend({
      sentAt: z.string(),
      sentBy: z.object({ id: z.string(), name: z.string() }).nullable(),
    }),
  ),
})
export type PayrollBatch = z.infer<typeof payrollSentSchema>['batches'][number]

export const loadPayroll = (signal?: AbortSignal) =>
  fetchJsonOr(`${timeApi}/time-off/payroll`, payrollSchema, { signal })

export const payrollCsvHref = `${timeApi}/time-off/payroll.csv`

export const loadPayrollSent = (signal?: AbortSignal) =>
  fetchJsonOr(`${timeApi}/time-off/payroll/sent`, payrollSentSchema, { signal })

export const payrollSentCsvHref = (sentAt: string) =>
  `${timeApi}/time-off/payroll/sent.csv?at=${encodeURIComponent(sentAt)}`

export const markSentToPayroll = async (ids: readonly string[]) =>
  z.object({ sent: z.number() }).parse(await send('/time-off/payroll/sent', 'POST', { ids }))
