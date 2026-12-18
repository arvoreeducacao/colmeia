import { z } from 'zod'

export const ownPunchSource = 'colmeia'

export const punchChannels = ['web', 'slack', 'adjustment'] as const
export type PunchChannel = (typeof punchChannels)[number]

export const overtimePolicies = ['payroll', 'hour_bank'] as const
export type OvertimePolicy = (typeof overtimePolicies)[number]

const weekdayMinutesSchema = z.array(z.number().int().min(0).max(1440)).length(7)

export const employerSchema = z.object({
  name: z.string().trim().min(1).max(120),
  taxId: z.string().trim().min(1).max(40),
})
export type Employer = z.infer<typeof employerSchema>

export const clockSettingsInputSchema = z.object({
  startsOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  contractTypes: z.array(z.string().trim().min(1).max(60)).max(20),
  withoutContract: z.boolean(),
  weekdayMinutes: weekdayMinutesSchema,
  toleranceMinutes: z.number().int().min(0).max(60),
  minimumBreakMinutes: z.number().int().min(0).max(240),
  overtime: z.enum(overtimePolicies),
  employers: z.array(employerSchema).max(10),
  softwareRegistration: z.string().trim().min(1).max(60).nullable(),
})
export type ClockSettingsInput = z.infer<typeof clockSettingsInputSchema>

export type ClockSettings = ClockSettingsInput & { updatedBy: string | null; updatedAt: string | null }

export const defaultClockSettings: ClockSettings = {
  startsOn: null,
  contractTypes: [],
  withoutContract: false,
  weekdayMinutes: [0, 480, 480, 480, 480, 480, 0],
  toleranceMinutes: 10,
  minimumBreakMinutes: 60,
  overtime: 'payroll',
  employers: [],
  softwareRegistration: null,
  updatedBy: null,
  updatedAt: null,
}

export const personRuleInputSchema = z.object({
  punches: z.boolean().nullable(),
  weekdayMinutes: weekdayMinutesSchema.nullable(),
})
export type PersonRuleInput = z.infer<typeof personRuleInputSchema>

export type PersonRule = PersonRuleInput & { personId: string; updatedBy: string; updatedAt: string }

export const adjustmentKinds = ['missing_punch', 'excused_day'] as const
export type AdjustmentKind = (typeof adjustmentKinds)[number]
export type AdjustmentStatus = 'pending' | 'approved' | 'declined' | 'cancelled'

export type Adjustment = {
  id: string
  personId: string
  date: string
  kind: AdjustmentKind
  time: string | null
  reason: string
  status: AdjustmentStatus
  requestedAt: string
  decidedBy: string | null
  decidedAt: string | null
  punchId: string | null
}

export type StoredAdjustment = Omit<Adjustment, 'time' | 'reason'>

export type MonthClosing = {
  month: string
  status: 'closed' | 'reopened'
  closedBy: string
  closedAt: string
  reopenedBy: string | null
  reopenedAt: string | null
}

export type OwnPunchInput = { id: string; personId: string; at: string; channel: PunchChannel }

export type OwnPunch = OwnPunchInput & { recordNumber: number }
