import { z } from 'zod'
import { addDays, type FlowStep } from '../flows/model.js'

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const OFFBOARDING_PREFIX = 'offboarding:'

export const askedByLeaver = (request: { requestedBy?: string | null; personId: string | null }) =>
  request.personId !== null && request.requestedBy === request.personId

export const exitTypes = [
  'Demissão pela empresa',
  'Pedido de demissão',
  'Fim de contrato',
  'Acordo entre as partes',
  'Demissão por justa causa',
] as const
export const exitTypeSchema = z.enum(exitTypes)
export type ExitType = z.infer<typeof exitTypeSchema>

export const noticeKinds = ['worked', 'paid', 'none'] as const
export const noticeKindSchema = z.enum(noticeKinds)
export type NoticeKind = z.infer<typeof noticeKindSchema>

export const noticeSchema = z.object({
  kind: noticeKindSchema,
  days: z.number().int().min(0).max(90),
  paidDays: z.number().int().min(0).max(90).default(0),
})
export type Notice = z.input<typeof noticeSchema>
export type SplitNotice = z.output<typeof noticeSchema>

export const exitOutputSchema = z.object({
  lastDay: calendarDate,
  notice: noticeSchema,
  fields: z.array(z.enum(['exit_type', 'exit_reason'])),
  approvedBy: z.uuid().nullable(),
  immediate: z.boolean().default(false),
  voluntary: z.boolean().default(false),
})
export type ExitOutput = z.infer<typeof exitOutputSchema>

export const isVoluntaryType = (type: string) => type === 'Pedido de demissão'

export const leaverDecided = (
  request: { requestedBy?: string | null; personId: string | null },
  exit: Pick<ExitOutput, 'voluntary'> | null | undefined,
) => askedByLeaver(request) || exit?.voluntary === true

export const bookedSchema = z.object({
  meetings: z.array(
    z.object({
      key: z.string(),
      title: z.string(),
      startsAt: z.string(),
      endsAt: z.string(),
      hostId: z.string(),
      eventId: z.string(),
    }),
  ),
})
export type BookedMeeting = z.infer<typeof bookedSchema>['meetings'][number]

export const bookedMeetings = (step: Pick<FlowStep, 'output' | 'definition'>) =>
  (bookedSchema.safeParse(step.output).data?.meetings ?? []).map((meeting) => ({
    ...meeting,
    with: step.definition.meetings.find((item) => item.key === meeting.key)?.with ?? null,
  }))

export const cutSystemSchema = z.enum(['google', 'slack'])
export type CutSystem = z.infer<typeof cutSystemSchema>

export const cutLineSchema = z.object({
  system: cutSystemSchema,
  at: z.string(),
  state: z.enum(['pending', 'done', 'failed', 'manual']),
  attempts: z.number().int().default(0),
  nextAt: z.string().nullable().default(null),
  reason: z.string().nullable().default(null),
  doneAt: z.string().nullable().default(null),
  doneBy: z.uuid().nullable().default(null),
  wait: z
    .object({
      toldAt: z.string().nullable().default(null),
      lateAt: z.string().nullable().default(null),
    })
    .nullable()
    .default(null),
})
export type CutLine = z.infer<typeof cutLineSchema>

export const cutoffSchema = z.object({
  confirmedAt: z.string(),
  confirmedBy: z.uuid(),
  confirmedByName: z.string(),
  lines: z.array(cutLineSchema),
})
export type Cutoff = z.infer<typeof cutoffSchema>

export const mailRouteSchema = z.object({
  to: z.uuid().nullable(),
  toName: z.string().nullable(),
  askedAt: z.string(),
  askedBy: z.uuid(),
  askedByName: z.string(),
  state: z.enum(['asked', 'manual', 'done']),
  confirmedAt: z.string().nullable().default(null),
  confirmedBy: z.uuid().nullable().default(null),
  doneAt: z.string().nullable().default(null),
  doneBy: z.uuid().nullable().default(null),
  attempts: z.number().int().default(0),
  nextAt: z.string().nullable().default(null),
  reason: z.string().nullable().default(null),
})
export type MailRoute = z.infer<typeof mailRouteSchema>

export const mailIsRouted = (route: MailRoute) => route.to === null || route.state === 'done'

export const exitApprovalSchema = z.object({
  status: z.enum(['waiting_ok', 'approved', 'refused', 'expired']),
  mailTo: z.uuid().nullable(),
  askedAt: z.string(),
  approvedAt: z.string().nullable().default(null),
  lastDay: calendarDate.nullable().default(null),
  suspendNow: z.boolean().default(false),
  renewals: z.number().int().default(0),
  stoppedAt: z.string().nullable().default(null),
  link: z.string().nullable().default(null),
})
export type ExitApproval = z.infer<typeof exitApprovalSchema>

export const approvalIsClosed = (approval: ExitApproval | null) =>
  approval?.status === 'refused' || approval?.status === 'expired'

export const keptFileSchema = z.object({ id: z.string(), title: z.string(), type: z.string() })
export type KeptFile = z.infer<typeof keptFileSchema>

export const leaverFilesSchema = z.object({
  readAt: z.string(),
  count: z.number().int(),
  suggested: z.array(z.string()),
  suggestedBy: z.enum(['ai', 'usage']),
  kept: z.array(keptFileSchema).default([]),
  folder: z.string().nullable().default(null),
  chosenAt: z.string().nullable().default(null),
  chosenBy: z.uuid().nullable().default(null),
  chosenByName: z.string().nullable().default(null),
  savedAt: z.string().nullable().default(null),
  savedBy: z.uuid().nullable().default(null),
})
export type LeaverFiles = z.infer<typeof leaverFilesSchema>

export const filesAreSettled = (files: LeaverFiles) =>
  files.chosenAt !== null && (files.kept.length === 0 || files.savedAt !== null)

export const DAYS_UNTIL_DELETION = 30

export const driveFolderId = (link: string): string | null =>
  /^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([\w-]{10,})(?:[?#].*)?$/.exec(
    link.trim(),
  )?.[1] ?? null

export const filesChoiceSchema = z.object({
  keep: z.array(z.string().min(1).max(200)).max(2000),
  folder: z.string().max(500).nullable(),
})
export type FilesChoice = z.infer<typeof filesChoiceSchema>

export const conversationOutputSchema = z.object({
  lastDay: calendarDate,
  points: z.array(z.string()),
  cutoff: cutoffSchema.nullable().default(null),
  mail: mailRouteSchema.nullable().default(null),
  files: leaverFilesSchema.nullable().default(null),
  approval: exitApprovalSchema.nullable().default(null),
})
export type ConversationOutput = z.infer<typeof conversationOutputSchema>

export const END_OF_DAY = '18:00'
export const SLACK_AFTER_EMAIL_MS = 60 * 60 * 1000

export const worksUntilLastDay = (exit: { notice: { kind: NoticeKind }; immediate?: boolean }) =>
  !exit.immediate && exit.notice.kind !== 'paid'

export const suspendsNow = (exit: ExitOutput | null, approved: boolean) =>
  exit !== null && approved && exit.approvedBy !== null && !worksUntilLastDay(exit)

export function cutTimes(
  exit: { notice: { kind: NoticeKind }; immediate?: boolean },
  confirmedAt: Date,
  endOfLastDay: Date,
): { google: Date; slack: Date } {
  const google =
    worksUntilLastDay(exit) && endOfLastDay.getTime() > confirmedAt.getTime() ? endOfLastDay : confirmedAt
  return { google, slack: new Date(google.getTime() + SLACK_AFTER_EMAIL_MS) }
}

export function openCutoff(input: {
  confirmedAt: Date
  confirmedBy: string
  confirmedByName: string
  times: { google: Date; slack: Date }
}): Cutoff {
  return cutoffSchema.parse({
    confirmedAt: input.confirmedAt.toISOString(),
    confirmedBy: input.confirmedBy,
    confirmedByName: input.confirmedByName,
    lines: cutSystemSchema.options.map((system) => ({
      system,
      at: input.times[system].toISOString(),
      state: 'pending',
    })),
  })
}

export function lineIsDue(line: CutLine, now: Date): boolean {
  if (line.state === 'pending') return Date.parse(line.at) <= now.getTime()
  return line.state === 'failed' && (line.nextAt === null || Date.parse(line.nextAt) <= now.getTime())
}

export const lineIsRefused = (line: CutLine) => line.state === 'failed' && line.nextAt === null

export const severanceAdjustSchema = z.object({ text: z.string(), corrected: z.boolean() })
export type SeveranceAdjust = z.infer<typeof severanceAdjustSchema>

export const severanceOutputSchema = z.object({
  lastDay: calendarDate,
  payBy: calendarDate,
  adjust: severanceAdjustSchema.nullable().default(null),
})

export const techBotSystemSchema = z.object({
  system: z.string(),
  state: z.enum(['has_access', 'likely', 'not_checked', 'clean', 'revoked', 'failed']),
})

export const endFailuresSchema = z.object({
  toldAt: z.string().nullable(),
  nextTryAt: z.string(),
  byHand: z.array(z.string()),
})
export type EndFailures = z.infer<typeof endFailuresSchema>

export const endOutputSchema = z.object({
  offboardedOn: calendarDate,
  pending: z.array(z.string()),
  failures: endFailuresSchema.nullable().default(null),
  techBotThread: z.string().nullable().default(null),
  techBotAskedAt: z.string().nullable().default(null),
  techBot: z.array(techBotSystemSchema).default([]),
})

export const exitPatchSchema = z
  .object({
    exitType: exitTypeSchema,
    reason: z.string().trim().min(1).max(300).nullable(),
    lastDay: calendarDate,
    notice: noticeSchema,
  })
  .partial()
  .strict()
export type ExitPatch = z.infer<typeof exitPatchSchema>

export const PAYMENT_DAYS = 10
export const MAX_WORKED_NOTICE_DAYS = 30

const noticeLabels: Record<NoticeKind, string> = {
  worked: 'trabalhado',
  paid: 'indenizado',
  none: 'sem aviso',
}

export const shortDate = (date: string) => `${Number(date.slice(8, 10))}/${Number(date.slice(5, 7))}`

export function personOf(subjectRef: string): string | null {
  const match = /^offboarding:([0-9a-f-]{36})$/.exec(subjectRef)
  return match ? (match[1] as string) : null
}

export function fullYears(startDate: string | null, today: string): number {
  if (!startDate || startDate > today) return 0
  const [startYear, startMonth, startDay] = startDate.split('-').map(Number) as [number, number, number]
  const [year, month, day] = today.split('-').map(Number) as [number, number, number]
  const years = year - startYear - (month < startMonth || (month === startMonth && day < startDay) ? 1 : 0)
  return Math.max(0, years)
}

export const JUST_CAUSE: ExitType = 'Demissão por justa causa'

export const endsAtApproval = (exitType: ExitType | string | null) => exitType === JUST_CAUSE

export function noticeDays(exitType: ExitType, startDate: string | null, today: string): number {
  if (exitType === 'Fim de contrato' || exitType === JUST_CAUSE) return 0
  if (exitType === 'Pedido de demissão') return 30
  return Math.min(90, 30 + 3 * fullYears(startDate, today))
}

export function splitNotice(notice: Notice, maxWorked: number = MAX_WORKED_NOTICE_DAYS): SplitNotice {
  if (notice.kind === 'none') return { kind: 'none', days: 0, paidDays: 0 }
  if (notice.kind === 'paid') return { kind: 'paid', days: notice.days + (notice.paidDays ?? 0), paidDays: 0 }
  const total = notice.days + (notice.paidDays ?? 0)
  const worked = Math.min(total, maxWorked)
  return { kind: 'worked', days: worked, paidDays: total - worked }
}

export function defaultNotice(
  exitType: ExitType,
  kind: NoticeKind | null,
  days: number,
  maxWorked: number = MAX_WORKED_NOTICE_DAYS,
): SplitNotice {
  if (days === 0) return { kind: 'none', days: 0, paidDays: 0 }
  const chosen = kind ?? (exitType === 'Pedido de demissão' ? 'worked' : 'paid')
  return splitNotice({ kind: chosen, days }, maxWorked)
}

export const indemnifiedDays = (notice: Notice): number =>
  notice.kind === 'paid' ? notice.days : notice.kind === 'worked' ? (notice.paidDays ?? 0) : 0

export function proposedLastDay(notice: Notice, today: string): string {
  return notice.kind === 'worked' ? addDays(today, notice.days) : addDays(today, 7)
}

export const payBy = (lastDay: string) => addDays(lastDay, PAYMENT_DAYS)

export const hasNotice = (notice: Notice): boolean => notice.kind !== 'none' && notice.days > 0

export function noticeText(notice: Notice): string {
  if (notice.kind === 'none') return 'sem aviso prévio'
  const paid = notice.kind === 'worked' ? (notice.paidDays ?? 0) : 0
  const base = `aviso ${noticeLabels[notice.kind]} de ${notice.days} dias`
  return paid > 0 ? `${base} e indenizado de ${paid} dias` : base
}

export function exitNote(output: ExitOutput, contractor = false): string {
  const notice = contractor
    ? '. O aviso segue o contrato de prestação de serviços'
    : `, ${noticeText(output.notice)}`
  return `Último dia ${shortDate(output.lastDay)}${notice}. Tipo e motivo ficam na ficha da pessoa, para Gente e DP.`
}

export function severanceItems(exitType: ExitType, notice: Notice): string[] {
  const base = ['Saldo de salário', 'Férias vencidas e proporcionais, com um terço', '13º proporcional']
  const paid = indemnifiedDays(notice)
  const paidNotice = paid > 0 ? [`Aviso prévio indenizado de ${paid} dias`] : []
  switch (exitType) {
    case 'Demissão pela empresa':
      return [...base, ...paidNotice, 'Multa de 40% do FGTS', 'Guias de saque do FGTS e do seguro-desemprego']
    case 'Acordo entre as partes':
      return [
        ...base,
        ...(paid > 0 ? [`Metade do aviso prévio indenizado de ${paid} dias`] : []),
        'Multa de 20% do FGTS',
        'Saque de até 80% do FGTS, sem seguro-desemprego',
      ]
    case 'Fim de contrato':
      return [...base, 'Guia de saque do FGTS']
    case 'Demissão por justa causa':
      return [
        'Saldo de salário',
        'Férias vencidas, com um terço',
        'Sem 13º proporcional, aviso prévio, multa ou saque do FGTS',
      ]
    case 'Pedido de demissão':
      return [
        ...base,
        ...(notice.kind === 'paid'
          ? ['Desconto do aviso prévio não cumprido, se a empresa não dispensou']
          : []),
        'Sem multa nem saque do FGTS',
      ]
  }
}

export const MAX_BATCH = 30

export const manyRequestSchema = z.object({
  personIds: z
    .array(z.uuid())
    .min(1)
    .max(MAX_BATCH)
    .refine((ids) => new Set(ids).size === ids.length),
  text: z.string().trim().min(3).max(4000),
  lastDay: z.iso.date().nullable().default(null),
})
export type ManyRequest = z.infer<typeof manyRequestSchema>
