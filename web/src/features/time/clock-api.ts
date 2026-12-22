import { z } from 'zod'
import { fetchJsonOr } from '../../api/fetch-json.js'
import { timeApi } from './api.js'

const clockApi = `${timeApi}/clock`
const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const clockStatusSchema = z.enum(['not_started', 'working', 'on_break', 'done'])
export type ClockStatus = z.infer<typeof clockStatusSchema>

const channel = z.enum(['web', 'slack', 'adjustment'])
export type PunchChannel = z.infer<typeof channel>

const employer = z.object({ name: z.string(), taxId: z.string() })
export type Employer = z.infer<typeof employer>

export const receiptSchema = z.object({
  recordNumber: z.number(),
  date: calendarDate,
  time: z.string(),
  channel,
  code: z.string(),
})
export type Receipt = z.infer<typeof receiptSchema>

const mirrorPunch = z.object({
  id: z.string(),
  time: z.string(),
  kind: z.enum(['in', 'out']),
  recordNumber: z.number().nullable(),
  channel: channel.nullable(),
})

const sourceFields = {
  source: z.enum(['colmeia', 'external']).default('colmeia'),
  punchUrl: z.string().nullable().default(null),
  balance: z.boolean().default(true),
  sourceRead: z.boolean().default(true),
}

export const meSchema = z.object({
  ...sourceFields,
  date: calendarDate,
  enabled: z.boolean(),
  required: z.boolean(),
  startsOn: calendarDate.nullable(),
  overtime: z.enum(['payroll', 'hour_bank']),
  employer: employer.nullable(),
  today: z
    .object({
      status: clockStatusSchema,
      workedMinutes: z.number(),
      expectedMinutes: z.number(),
      punches: z.array(mirrorPunch.extend({ receipt: receiptSchema.nullable() })),
    })
    .nullable(),
  weekBalanceMinutes: z.number().default(0),
  monthBalanceMinutes: z.number().default(0),
  monthAbsences: z.number().default(0),
  monthIncomplete: z.number().default(0),
})
export type Me = z.infer<typeof meSchema>
export type TodayPunch = NonNullable<Me['today']>['punches'][number]

export const punchResultSchema = z.object({
  kind: z.enum(['in', 'out']),
  status: clockStatusSchema,
  workedMinutes: z.number(),
  expectedMinutes: z.number(),
  employer: employer.nullable(),
  receipt: receiptSchema.nullable(),
})
export type PunchResult = z.infer<typeof punchResultSchema>

export const dayFlags = ['absent', 'incomplete', 'short_break', 'overtime', 'short'] as const
export type DayFlag = (typeof dayFlags)[number]

const dayOff = z.enum(['rest', 'holiday', 'leave', 'vacation', 'day_off', 'excused', 'before_start'])
export type DayOff = z.infer<typeof dayOff>

export const mirrorDaySchema = z.object({
  date: calendarDate,
  punches: z.array(mirrorPunch),
  workedMinutes: z.number(),
  expectedMinutes: z.number(),
  balanceMinutes: z.number(),
  breakMinutes: z.number().nullable(),
  dayOff: dayOff.nullable(),
  flags: z.array(z.enum(dayFlags)),
  today: z.boolean(),
  future: z.boolean(),
})
export type MirrorDay = z.infer<typeof mirrorDaySchema>

export const adjustmentSchema = z.object({
  id: z.string(),
  personId: z.string(),
  date: calendarDate,
  kind: z.enum(['missing_punch', 'excused_day']),
  time: z.string().nullable(),
  reason: z.string(),
  status: z.enum(['pending', 'approved', 'declined', 'cancelled']),
  requestedAt: z.string(),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  punchId: z.string().nullable(),
})
export type Adjustment = z.infer<typeof adjustmentSchema>
export type AdjustmentKind = Adjustment['kind']

const closingSchema = z.object({
  month: z.string(),
  status: z.enum(['closed', 'reopened']),
  closedBy: z.string(),
  closedAt: z.string(),
  reopenedBy: z.string().nullable(),
  reopenedAt: z.string().nullable(),
})
export type MonthClosing = z.infer<typeof closingSchema>

export const totalsSchema = z.object({
  expectedMinutes: z.number(),
  workedMinutes: z.number(),
  overtimeMinutes: z.number(),
  shortMinutes: z.number(),
  absenceMinutes: z.number(),
  absences: z.number(),
  incompleteDays: z.number(),
  shortBreakDays: z.number(),
})

export const personMonthSchema = z.object({
  ...sourceFields,
  personId: z.string(),
  personName: z.string(),
  month: z.string(),
  required: z.boolean(),
  contractType: z.string().nullable(),
  days: z.array(mirrorDaySchema),
  totals: totalsSchema,
  adjustments: z.array(adjustmentSchema),
  closing: closingSchema.nullable(),
  canRequest: z.boolean(),
  canDecide: z.boolean(),
})
export type PersonMonth = z.infer<typeof personMonthSchema>

export const pendingSchema = z.object({
  items: z.array(adjustmentSchema.extend({ personName: z.string(), dayPunches: z.array(z.string()) })),
})
export type PendingAdjustment = z.infer<typeof pendingSchema>['items'][number]

export const pendingKinds = [
  'adjustment_pending',
  'absence',
  'incomplete',
  'short_break',
  'time_off',
] as const
export type PendingKind = (typeof pendingKinds)[number]

export const companyRowSchema = z.object({
  personId: z.string(),
  name: z.string(),
  teamId: z.string().nullable(),
  expectedMinutes: z.number(),
  workedMinutes: z.number(),
  overtimeMinutes: z.number(),
  shortMinutes: z.number(),
  absences: z.number(),
  incompleteDays: z.number(),
  shortBreakDays: z.number(),
  pendingAdjustments: z.number(),
  pending: z
    .object({ kind: z.string(), date: calendarDate.nullable() })
    .nullable()
    .transform((value) =>
      value && (pendingKinds as readonly string[]).includes(value.kind)
        ? { kind: value.kind as PendingKind, date: value.date }
        : null,
    ),
})
export type CompanyRow = z.infer<typeof companyRowSchema>

export const companySchema = z.object({
  ...sourceFields,
  month: z.string(),
  enabled: z.boolean(),
  startsOn: calendarDate.nullable(),
  overtime: z.enum(['payroll', 'hour_bank']),
  closing: closingSchema.nullable(),
  canClose: z.boolean(),
  totals: z.object({
    people: z.number(),
    absences: z.number(),
    overtimeMinutes: z.number(),
    shortMinutes: z.number(),
    incompleteDays: z.number(),
    shortBreakDays: z.number(),
    pendingAdjustments: z.number(),
  }),
  rows: z.array(companyRowSchema),
})
export type CompanyMonth = z.infer<typeof companySchema>

const weekdayMinutes = z.array(z.number()).length(7)

export const clockSettingsSchema = z.object({
  startsOn: calendarDate.nullable(),
  contractTypes: z.array(z.string()),
  withoutContract: z.boolean(),
  weekdayMinutes,
  toleranceMinutes: z.number(),
  minimumBreakMinutes: z.number(),
  overtime: z.enum(['payroll', 'hour_bank']),
  employers: z.array(employer),
  softwareRegistration: z.string().nullable(),
})
export type ClockSettings = z.infer<typeof clockSettingsSchema>

export const settingsViewSchema = z.object({
  source: sourceFields.source,
  connection: z
    .object({ configured: z.boolean(), lastReadAt: z.string().nullable(), error: z.string().nullable() })
    .nullable()
    .default(null),
  settings: clockSettingsSchema,
  contractTypes: z.array(z.object({ name: z.string(), count: z.number() })),
  withoutContractCount: z.number(),
  punchingCount: z.number(),
  exceptions: z.array(
    z.object({
      personId: z.string(),
      name: z.string(),
      contractType: z.string().nullable(),
      punches: z.boolean().nullable(),
      weekdayMinutes: weekdayMinutes.nullable(),
    }),
  ),
})
export type SettingsView = z.infer<typeof settingsViewSchema>

const failureSchema = z.object({ error: z.string() })

export class ClockRequestError extends Error {
  constructor(readonly code: string) {
    super(code)
  }
}

async function send<T>(
  path: string,
  method: 'POST' | 'PUT' | 'DELETE',
  payload: unknown,
  schema: z.ZodType<T>,
): Promise<T> {
  const response = await fetch(`${clockApi}${path}`, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: method === 'DELETE' ? undefined : JSON.stringify(payload ?? {}),
  })
  if (!response.ok) {
    const parsed = failureSchema.safeParse(await response.json().catch(() => ({})))
    throw new ClockRequestError(parsed.success ? parsed.data.error : 'unknown')
  }
  if (response.status === 204) return schema.parse(undefined)
  return schema.parse(await response.json())
}

type Examples = typeof import('./clock-examples.js')

function example<T>(pick: (examples: Examples) => T): (() => Promise<T>) | undefined {
  if (!import.meta.env.DEV) return undefined
  return async () => pick(await import('./clock-examples.js'))
}

export const loadMe = (signal: AbortSignal) =>
  fetchJsonOr(`${clockApi}/me`, meSchema, { signal, fallback: example((data) => data.meExample) })

export const loadPersonMonth = (personId: string, month: string) => (signal: AbortSignal) =>
  fetchJsonOr(`${clockApi}/people/${encodeURIComponent(personId)}/months/${month}`, personMonthSchema, {
    signal,
    fallback: example((data) => ({
      ...data.personMonthExample,
      personId,
      personName:
        data.companyExample.rows.find((row) => row.personId === personId)?.name ??
        data.personMonthExample.personName,
      month,
    })),
  })

export const loadPending = (signal: AbortSignal) =>
  fetchJsonOr(`${clockApi}/adjustments/pending`, pendingSchema, {
    signal,
    fallback: example((data) => data.pendingExample),
  })

export const loadCompanyMonth = (month: string) => (signal: AbortSignal) =>
  fetchJsonOr(`${clockApi}/company/months/${month}`, companySchema, {
    signal,
    fallback: example((data) => ({ ...data.companyExample, month })),
  })

export const loadClockSettings = (signal: AbortSignal) =>
  fetchJsonOr(`${clockApi}/settings`, settingsViewSchema, {
    signal,
    fallback: example((data) => data.settingsExample),
  })

export const punch = (expected: ClockStatus) => send('/me/punches', 'POST', { expected }, punchResultSchema)

export const requestAdjustment = (input: {
  date: string
  kind: AdjustmentKind
  time: string | null
  reason: string
}) => send('/me/adjustments', 'POST', input, adjustmentSchema)

export const cancelAdjustment = (id: string) =>
  send(`/me/adjustments/${encodeURIComponent(id)}`, 'DELETE', null, z.undefined())

export const decideAdjustment = (id: string, approve: boolean) =>
  send(`/adjustments/${encodeURIComponent(id)}/decision`, 'POST', { approve }, adjustmentSchema)

export const closeMonth = (month: string) => send(`/company/months/${month}/close`, 'POST', {}, closingSchema)

export const reopenMonth = (month: string) =>
  send(`/company/months/${month}/reopen`, 'POST', {}, closingSchema)

export const saveClockSettings = (settings: ClockSettings) =>
  send('/settings', 'PUT', settings, settingsViewSchema)

export const savePersonRule = (
  personId: string,
  rule: { punches: boolean | null; weekdayMinutes: number[] | null },
) => send(`/settings/people/${encodeURIComponent(personId)}`, 'PUT', rule, settingsViewSchema)

export const payrollFileHref = (month: string) => `${clockApi}/company/months/${month}/payroll.csv`
