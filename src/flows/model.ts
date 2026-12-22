import { z } from 'zod'
import { nationalHolidays } from '../time/holidays.js'

export const flowKinds = ['hiring', 'admission', 'position_change', 'time_off', 'offboarding'] as const
export const flowKindSchema = z.enum(flowKinds)
export type FlowKind = z.infer<typeof flowKindSchema>

export const flowOwners = ['agent', 'people_team', 'leader', 'payroll', 'person'] as const
export const flowOwnerSchema = z.enum(flowOwners)
export type FlowOwner = z.infer<typeof flowOwnerSchema>

export const flowApprovers = ['people_team', 'leader', 'payroll'] as const
export const flowApproverSchema = z.enum(flowApprovers)
export type FlowApprover = z.infer<typeof flowApproverSchema>

export const flowTriggers = ['request', 'application_hired'] as const
export const flowTriggerSchema = z.enum(flowTriggers)
export type FlowTrigger = z.infer<typeof flowTriggerSchema>

export const flowAnchors = ['request', 'start_date', 'end_date'] as const
export const flowAnchorSchema = z.enum(flowAnchors)
export type FlowAnchor = z.infer<typeof flowAnchorSchema>

const keySchema = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/)
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

export const collectedDocumentSchema = z.object({
  key: keySchema,
  name: z.string().trim().min(1).max(80),
  tier: z.enum(['personal', 'health']),
  required: z.boolean(),
})
export type CollectedDocument = z.infer<typeof collectedDocumentSchema>

export const meetingSchema = z.object({
  key: keySchema,
  title: z.string().trim().min(1).max(80),
  day: z.number().int().min(-120).max(365),
  time: timeSchema,
  minutes: z.number().int().min(10).max(240),
  with: z.enum(['people_team', 'leader', 'ceo', 'payroll']),
})
export type Meeting = z.infer<typeof meetingSchema>

export const flowStepSchema = z.object({
  key: keySchema,
  name: z.string().trim().min(1).max(80),
  detail: z.string().trim().max(160).nullable(),
  day: z.number().int().min(-120).max(365),
  until: z.boolean(),
  owner: flowOwnerSchema,
  action: keySchema.nullable(),
  prepares: z.string().trim().max(160).nullable(),
  approval: flowApproverSchema.nullable(),
  collects: z.array(collectedDocumentSchema).max(30),
  meetings: z.array(meetingSchema).max(20),
})
export type FlowStepDefinition = z.infer<typeof flowStepSchema>

export const flowDocumentSchema = z.object({
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(20000),
  changed: z.object({ by: z.string(), at: z.string() }).optional(),
})
export type FlowDocument = z.infer<typeof flowDocumentSchema>

export const flowDefinitionSchema = z
  .object({
    startsWith: flowTriggerSchema,
    anchor: flowAnchorSchema,
    planApprover: flowApproverSchema.nullable(),
    board: z.string().trim().min(1).max(60).nullable(),
    contract: z.literal('pj').optional(),
    documents: z.array(flowDocumentSchema).max(40),
    steps: z.array(flowStepSchema).min(1).max(40),
  })
  .superRefine((definition, ctx) => {
    const keys = new Set<string>()
    definition.steps.forEach((step, index) => {
      if (keys.has(step.key)) {
        ctx.addIssue({ code: 'custom', path: ['steps', index, 'key'], message: 'step keys must be unique' })
      }
      keys.add(step.key)
      if (step.owner === 'agent' && !step.action) {
        ctx.addIssue({
          code: 'custom',
          path: ['steps', index, 'action'],
          message: 'a step the agent owns needs an action',
        })
      }
      const documentKeys = new Set(step.collects.map((document) => document.key))
      if (documentKeys.size !== step.collects.length) {
        ctx.addIssue({
          code: 'custom',
          path: ['steps', index, 'collects'],
          message: 'document keys must be unique',
        })
      }
      const meetingKeys = new Set(step.meetings.map((meeting) => meeting.key))
      if (meetingKeys.size !== step.meetings.length) {
        ctx.addIssue({
          code: 'custom',
          path: ['steps', index, 'meetings'],
          message: 'meeting keys must be unique',
        })
      }
    })
  })
export type FlowDefinition = z.infer<typeof flowDefinitionSchema>

export const stepStatuses = [
  'pending',
  'running',
  'waiting',
  'awaiting_approval',
  'done',
  'skipped',
  'failed',
] as const
export type StepStatus = (typeof stepStatuses)[number]

export const requestStatuses = [
  'planning',
  'awaiting_plan_approval',
  'running',
  'done',
  'cancelled',
  'failed',
] as const
export type RequestStatus = (typeof requestStatuses)[number]

export const requestSources = ['web', 'slack', 'mcp', 'event'] as const
export type RequestSource = (typeof requestSources)[number]

export type FlowTemplateSummary = {
  id: string
  kind: FlowKind
  name: string
  publishedVersion: number | null
  draftVersion: number | null
  activeRequests: number
}

export type FlowTemplateVersion = {
  version: number
  definition: FlowDefinition
  savedBy: string | null
  savedAt: string
  publishedBy: string | null
  publishedAt: string | null
}

export type FlowTemplate = {
  id: string
  kind: FlowKind
  name: string
  createdAt: string
  archivedAt: string | null
  versions: FlowTemplateVersion[]
}

export type PlanSkip = { key: string; reason: string }

export type FlowPlan = {
  summary: string
  missing: string[]
  skipped: PlanSkip[]
  templateReason: string | null
}

export type FlowRequest = {
  id: string
  kind: FlowKind
  templateId: string | null
  templateVersion: number | null
  subjectRef: string
  personId: string | null
  title: string
  requestText: string
  requestedBy: string | null
  source: RequestSource
  status: RequestStatus
  plan: FlowPlan | null
  anchorDate: string | null
  cardId: string | null
  error: string | null
  createdAt: string
  updatedAt: string
  closedAt: string | null
}

export type FlowStep = {
  id: string
  requestId: string
  position: number
  key: string
  definition: FlowStepDefinition
  owner: FlowOwner
  approval: FlowApprover | null
  assigneeId: string | null
  status: StepStatus
  dueDate: string | null
  runsOn: string | null
  wakeAt: string | null
  note: string | null
  feedback: string | null
  output: unknown
  attempts: number
  startedAt: string | null
  finishedAt: string | null
}

export const finishedStep = (status: StepStatus) => status === 'done' || status === 'skipped'

export type WaitingStep = { owner: FlowOwner; name: string; dueDate: string | null }

export function waitingSteps(
  steps: readonly Pick<FlowStep, 'owner' | 'approval' | 'status' | 'dueDate' | 'definition'>[],
): WaitingStep[] {
  return steps
    .flatMap((step): WaitingStep[] => {
      const { name } = step.definition
      if (step.status === 'waiting' && step.owner !== 'agent')
        return [{ owner: step.owner, name, dueDate: step.dueDate }]
      if (step.status === 'awaiting_approval' && step.approval)
        return [{ owner: step.approval, name, dueDate: step.dueDate }]
      return []
    })
    .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'))
}

export function waitingOn(
  steps: readonly Pick<FlowStep, 'owner' | 'approval' | 'status' | 'dueDate' | 'definition'>[],
): FlowOwner[] {
  return [...new Set(waitingSteps(steps).map((step) => step.owner))]
}

export const openRequest = (status: RequestStatus) =>
  status !== 'done' && status !== 'cancelled' && status !== 'failed'

export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

export function workingDayOnOrBefore(date: string, daysOff: ReadonlySet<string>): string {
  let day = date
  for (let guard = 0; guard < 30; guard++) {
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
    const holidays = nationalHolidays(Number(day.slice(0, 4)))
    if (weekday !== 0 && weekday !== 6 && !daysOff.has(day) && !holidays.includes(day)) return day
    day = addDays(day, -1)
  }
  return day
}

export const EMAIL_LEAD_DAYS = 5

export const scheduledEmail = (step: Pick<FlowStepDefinition, 'until'> & { action?: string | null }) =>
  step.action === 'draft_email' && !step.until

export function stepDates(
  step: Pick<FlowStepDefinition, 'day' | 'until' | 'collects'> & { action?: string | null },
  anchorDate: string | null,
  daysOff: ReadonlySet<string> = new Set(),
): { dueDate: string | null; runsOn: string | null } {
  if (!anchorDate) return { dueDate: null, runsOn: null }
  const date = addDays(anchorDate, step.day)
  if (scheduledEmail(step)) {
    const dueDate = workingDayOnOrBefore(date, daysOff)
    return { dueDate, runsOn: addDays(dueDate, -EMAIL_LEAD_DAYS) }
  }
  const dueDate = step.until && step.collects.length > 0 ? workingDayOnOrBefore(date, daysOff) : date
  return { dueDate, runsOn: step.until ? null : dueDate }
}

export const parallelActions: ReadonlySet<string> = new Set([
  'request_accounts',
  'request_equipment',
  'request_kit',
  'brief_leader',
  'draft_signature',
  'send_contract',
  'request_revoke',
  'request_equipment_return',
  'request_benefits_end',
  'inform_person',
  'follow_medical_exam',
  'prepare_health_plan',
  'prepare_accountant_package',
  'send_journey_message',
  'draft_email',
  'nudge_leader',
  'prepare_leitura_offboarding',
  'send_checkin',
  'read_checkin',
])

export const IMPORT_PREFIX = 'import:'

export const isImported = (request: Pick<FlowRequest, 'subjectRef'>) =>
  request.subjectRef.startsWith(IMPORT_PREFIX)

export type ImportedItems = { done: readonly string[]; open: readonly string[] }

export type ImportedStep = {
  definition: FlowStepDefinition
  status: 'pending' | 'skipped' | 'done'
  note: string | null
  dueDate: string | null
  runsOn: string | null
}

export const OUTSIDE_IMPORT = 'Fora da lista de onde o pedido veio.'

export function importedStep(
  step: FlowStepDefinition,
  items: ImportedItems | undefined,
  anchorDate: string | null,
  keepActions: ReadonlySet<string> = new Set(),
): ImportedStep {
  const dates = stepDates(step, anchorDate)
  if (!items) return { definition: step, status: 'skipped', note: OUTSIDE_IMPORT, ...dates }
  const note = [
    items.done.length ? `Feito antes: ${items.done.join(', ')}.` : null,
    items.open.length ? `Falta: ${items.open.join(', ')}.` : null,
  ]
    .filter(Boolean)
    .join(' ')
  const status = items.open.length ? ('pending' as const) : ('done' as const)
  if (
    step.owner === 'agent' &&
    step.approval === 'people_team' &&
    step.action &&
    keepActions.has(step.action)
  )
    return { definition: step, status, note: note || null, ...dates }
  const manual: FlowStepDefinition = {
    ...step,
    owner: step.owner === 'agent' ? 'people_team' : step.owner,
    action: null,
    prepares: null,
    approval: null,
    collects: [],
    meetings: [],
  }
  return { definition: manual, status, note: note || null, ...dates }
}

const beforeDocumentsActions: ReadonlySet<string> = new Set([
  'send_contract',
  'request_accounts',
  'request_equipment',
  'draft_email',
  'schedule_meetings',
  'follow_medical_exam',
])

export function canStart(
  steps: readonly Pick<FlowStep, 'position' | 'status' | 'approval' | 'runsOn' | 'definition'>[],
  step: Pick<FlowStep, 'position' | 'status' | 'runsOn' | 'definition'>,
  today: string,
  anchorKnown: boolean,
): boolean {
  if (step.status !== 'pending') return false
  if (!step.definition.until && !anchorKnown) return false
  if (step.runsOn && step.runsOn > today) return false
  return steps
    .filter((earlier) => earlier.position < step.position)
    .every((earlier) => {
      if (finishedStep(earlier.status)) return true
      if (earlier.status !== 'pending' && parallelActions.has(earlier.definition.action ?? '')) return true
      if (
        earlier.status !== 'pending' &&
        earlier.definition.action === 'request_documents' &&
        beforeDocumentsActions.has(step.definition.action ?? '')
      )
        return true
      if (earlier.status === 'pending' || earlier.status === 'running' || earlier.status === 'failed')
        return false
      return earlier.approval === null
    })
}
