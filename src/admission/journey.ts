import { z } from 'zod'
import { type AgentActionLog, runAgentStep } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { Viewer } from '../core/types.js'
import {
  type ActionContext,
  type ActionResult,
  type FlowAction,
  type FlowEngine,
  FlowError,
  requestRef,
} from '../flows/engine.js'
import { leaderOf } from '../flows/handoff.js'
import { type FlowRequest, type FlowStep, scheduledEmail } from '../flows/model.js'
import { isPeopleTeam } from '../flows/policy.js'
import { salaryText } from '../promotion/model.js'
import type { RecruitingHires } from '../recruiting/hires.js'
import type { Calendar } from '../recruiting/ports.js'
import type { SlackDirect } from '../slack/web-api.js'
import { emailSubject } from './email-starter.js'
import { firstDayAgenda, sendMoment, sendMomentText } from './first-day.js'
import {
  checkinQuestions,
  JOURNEY_CHECKIN,
  JOURNEY_EMAIL,
  JOURNEY_HANDOVER,
  JOURNEY_LEADER,
  JOURNEY_MESSAGE,
  JOURNEY_REVIEW,
  PLACEHOLDER,
} from './journey-starter.js'
import { applicationOf, type BookedMeeting, meetingsOutputSchema } from './model.js'
import { dayLabel } from './time.js'

export {
  checkinQuestions,
  JOURNEY_CHECKIN,
  JOURNEY_EMAIL,
  JOURNEY_HANDOVER,
  JOURNEY_LEADER,
  JOURNEY_MESSAGE,
  JOURNEY_REVIEW,
  PLACEHOLDER,
}

const AGENT = 'onboarding_journey'
const DAY = 24 * 60 * 60 * 1000
export const REMIND_AFTER_DAYS = 3
export const CONCERN_AT_OR_BELOW = 2

const scaleKeys = checkinQuestions.filter((question) => question.kind === 'scale').map((q) => q.key)

export const answerInputSchema = z.object({
  values: z
    .record(z.string(), z.number().int().min(1).max(5))
    .refine(
      (values) => scaleKeys.every((key) => key in values) && Object.keys(values).length === scaleKeys.length,
      {
        message: 'every scale question needs an answer',
      },
    ),
  text: z.string().trim().max(2000).nullable().default(null),
})
export type AnswerInput = z.infer<typeof answerInputSchema>

const answersSchema = z.object({
  values: z.record(z.string(), z.number()),
  text: z.string().nullable(),
  answeredAt: z.string(),
})

const readingSchema = z.object({
  concern: z.boolean(),
  summary: z.string(),
  suggestion: z.string(),
})
export type CheckinReading = z.infer<typeof readingSchema>

export const journeyOutputSchema = z.object({
  draft: z.string().nullable().default(null),
  sentAt: z.string().nullable().default(null),
  remindedAt: z.string().nullable().optional(),
  answers: answersSchema.nullable().optional(),
  noAnswer: z.boolean().optional(),
  reading: readingSchema.nullable().optional(),
  needsText: z.boolean().optional(),
  approvedAt: z.string().nullable().optional(),
  agenda: z.string().nullable().optional(),
})
export type JourneyOutput = z.infer<typeof journeyOutputSchema>

export type JourneyDeps = {
  engine: Pick<FlowEngine, 'stepsOf' | 'patchStep' | 'wake' | 'openOfPerson' | 'requestOf' | 'approveStep'>
  core: Pick<CoreStore, 'getPerson' | 'readField'> & Partial<Pick<CoreStore, 'listTeams'>>
  hires?: Pick<RecruitingHires, 'message'>
  gateway?: ModelGateway
  actions?: AgentActionLog
  baseUrl: string
  slackSignupUrl?: string | null
  calendar?: Pick<Calendar, 'eventTime'>
  timeZone?: string
}

export function slackSignupUrlOf(env: NodeJS.ProcessEnv): string | null {
  const value = env.SLACK_SIGNUP_URL?.trim()
  if (!value) return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('SLACK_SIGNUP_URL is not a valid URL')
  }
  if (url.protocol !== 'https:') throw new Error('SLACK_SIGNUP_URL must be an https URL')
  return url.toString()
}

export class JourneyError extends Error {
  constructor(
    readonly code: 'not_found' | 'forbidden' | 'invalid_state' | 'invalid_input',
    message: string,
  ) {
    super(message)
    this.name = 'JourneyError'
  }
}

const parseOutput = (value: unknown): JourneyOutput | null => {
  const parsed = journeyOutputSchema.safeParse(value ?? {})
  return parsed.success ? parsed.data : null
}

function scheduledFor(step: Pick<FlowStep, 'definition' | 'output'>): boolean {
  const output = parseOutput(step.output)
  return step.definition.action === JOURNEY_EMAIL && Boolean(output?.approvedAt) && !output?.sentAt
}

function unfinished(text: string): void {
  if (PLACEHOLDER.test(text)) {
    throw new FlowError('invalid_input', 'the message still has a part to complete')
  }
}

const approvalTextSchema = z.object({ text: z.string().trim().min(1).max(4000).nullable().default(null) })

const journeyActions: readonly string[] = [
  JOURNEY_MESSAGE,
  JOURNEY_CHECKIN,
  JOURNEY_REVIEW,
  JOURNEY_EMAIL,
  JOURNEY_LEADER,
]

const PAY = '{remuneracao}'
const FIRST_DAY_AGENDA = '{agenda_primeiro_dia}'
const PERSON_UNREACHABLE = 'O Slack não achou a pessoa.'
const sentBy = { slack: 'Mandada no Slack.' } as const
const PAY_PURPOSE = 'admission_proposal_email'

export type Company = 'Leitura' | 'Escrita'

export const companyFacts: Record<Company, { name: string; taxId: string; payday: string }> = {
  Leitura: {
    name: 'Árvore',
    taxId: '19.004.863/0001-65',
    payday: 'o salário cai no último dia útil do mês',
  },
  Escrita: {
    name: 'SuperAutor',
    taxId: '32.754.842/0001-25',
    payday: 'o salário cai no dia 5 de cada mês',
  },
}

export const companyOf = (workEmail: string | null | undefined): Company =>
  workEmail?.toLowerCase().endsWith('@superautor.com.br') ? 'Escrita' : 'Leitura'

const shortDay = (date: string | null) =>
  date ? `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}` : '[cole aqui a data de início]'

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

export type TemplateValues = {
  name: string
  leader: string | null
  company?: Company
  workEmail?: string | null
  startDate?: string | null
  slackSignupUrl?: string | null
  startLabel?: string | null
  agenda?: string | null
}

const SLACK_SIGNUP = '{slack_cadastro}'

const withoutSlackSignup = (body: string) =>
  !body.includes(SLACK_SIGNUP)
    ? body
    : body
        .split('\n')
        .filter((line) => !line.includes(SLACK_SIGNUP))
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')

export function fillTemplate(body: string, values: TemplateValues): string {
  const company = companyFacts[values.company ?? 'Leitura']
  return (
    values.slackSignupUrl ? body.replaceAll(SLACK_SIGNUP, values.slackSignupUrl) : withoutSlackSignup(body)
  )
    .replaceAll('{nome}', values.name)
    .replaceAll('{lideranca}', values.leader ?? 'sua liderança')
    .replaceAll('{empresa}', company.name)
    .replaceAll('{cnpj}', company.taxId)
    .replaceAll('{dia_pagamento}', company.payday)
    .replaceAll('{email_trabalho}', values.workEmail ?? '[cole aqui o e-mail de trabalho]')
    .replaceAll('{data_inicio}', shortDay(values.startDate ?? null))
    .replaceAll('{dia_inicio}', values.startLabel ?? '[cole aqui a data de início]')
    .replaceAll(FIRST_DAY_AGENDA, values.agenda ?? '[cole aqui a agenda do primeiro dia]')
    .trim()
}

export const withPay = (text: string, salary: string | null): string =>
  text.includes(PAY) ? text.replaceAll(PAY, salary ? salaryText(salary) : '[valor a confirmar]') : text

export function ruleReading(answers: z.infer<typeof answersSchema>): CheckinReading {
  const low = Object.entries(answers.values).filter(([, value]) => value <= CONCERN_AT_OR_BELOW)
  const labels = low
    .map(([key]) => checkinQuestions.find((question) => question.key === key)?.text)
    .filter((text): text is string => Boolean(text))
  if (low.length === 0) {
    return { concern: false, summary: 'Respostas positivas, sem sinal de alerta.', suggestion: '' }
  }
  return {
    concern: true,
    summary: `Nota baixa em: ${labels.join(' ')}`,
    suggestion: 'Conversar com a pessoa nesta semana para entender o que falta e combinar o próximo passo.',
  }
}

const readingSystem = [
  'You read the answers a new employee gave in a short integration check-in.',
  'Decide if the people team and the leader should act now. A score of 2 or less on a 1 to 5 scale, or a text that shows distress, confusion about the role, isolation or a problem with the leader, is a concern.',
  'Write summary and suggestion in Brazilian Portuguese, plain and short, for the people team.',
  'The summary states what the answers show in one or two sentences, without judging the person.',
  'The suggestion is one concrete action for the leader this week. Leave it empty when there is no concern.',
].join('\n')

export class JourneyService {
  private direct: SlackDirect | undefined

  constructor(private readonly deps: JourneyDeps) {}

  private get timeZone(): string {
    return this.deps.timeZone ?? 'America/Sao_Paulo'
  }

  private async firstDayMeetings(request: FlowRequest): Promise<BookedMeeting[] | 'not_booked'> {
    const step = (await this.deps.engine.stepsOf(request.id)).find(
      (candidate) => candidate.definition.action === 'schedule_meetings',
    )
    if (!step || step.status === 'skipped') return []
    if (step.status !== 'done') return 'not_booked'
    const booked = meetingsOutputSchema.safeParse(step.output)
    if (!booked.success) return []
    const current = await Promise.all(
      booked.data.meetings.map(async (meeting) => {
        const time = await this.deps.calendar?.eventTime(meeting.hostId, meeting.eventId).catch(() => null)
        if (time?.cancelled) return null
        return time ? { ...meeting, startsAt: time.startsAt, endsAt: time.endsAt } : meeting
      }),
    )
    return current.filter((meeting) => meeting !== null)
  }

  async meetingsOf(request: FlowRequest): Promise<BookedMeeting[]> {
    const meetings = await this.firstDayMeetings(request)
    return meetings === 'not_booked' ? [] : meetings
  }

  private async withCurrentAgenda(
    request: FlowRequest,
    output: JourneyOutput,
  ): Promise<JourneyOutput | null> {
    if (!output.agenda || !output.draft?.includes(output.agenda)) return output
    const meetings = await this.firstDayMeetings(request)
    const agenda =
      meetings === 'not_booked' ? null : firstDayAgenda(meetings, request.anchorDate, this.timeZone)
    if (!agenda) return null
    return { ...output, agenda, draft: output.draft.replace(output.agenda, () => agenda) }
  }

  connectSlack(direct: SlackDirect): void {
    this.direct = direct
  }

  private async dm(personId: string | null | undefined, text: string): Promise<boolean> {
    if (!personId || !this.direct) return false
    const person = await this.deps.core.getPerson(personId)
    if (!person?.workEmail) return false
    const user = await this.direct.userByEmail(person.workEmail.toLowerCase())
    if (!user) return false
    await this.direct.direct(user, { text })
    return true
  }

  private async names(request: FlowRequest) {
    const person = request.personId ? await this.deps.core.getPerson(request.personId) : undefined
    const leaderId = person ? await leaderOf(this.deps.core, person) : null
    const leader = leaderId ? await this.deps.core.getPerson(leaderId) : undefined
    return {
      person,
      name: person ? firstName(person.preferredName ?? person.name) : null,
      leader: leader ? firstName(leader.preferredName ?? leader.name) : null,
      leaderId,
    }
  }

  private async toPerson(ctx: ActionContext, draft: string): Promise<'slack' | null> {
    return (await this.dm(ctx.request.personId, draft)) ? 'slack' : null
  }

  private documentFor(ctx: ActionContext, company?: Company) {
    const name = normalize(ctx.step.definition.name)
    const variant = company ? normalize(`${ctx.step.definition.name} (${company})`) : null
    return (
      (variant && ctx.definition.documents.find((document) => normalize(document.title) === variant)) ||
      ctx.definition.documents.find((document) => normalize(document.title) === name)
    )
  }

  checkinUrl(): string {
    return `${this.deps.baseUrl.replace(/\/$/, '')}/me/journey`
  }

  private manual(draft: string, note: string): ActionResult {
    return {
      status: 'waiting',
      note: `${note} Mande à mão o texto preparado e conclua esta etapa.`,
      output: { draft, sentAt: null },
    }
  }

  private async sendMessage(ctx: ActionContext, draft: string): Promise<ActionResult> {
    const sent = await this.toPerson(ctx, draft)
    if (!sent) return this.manual(draft, PERSON_UNREACHABLE)
    return { status: 'done', note: sentBy[sent], output: { draft, sentAt: ctx.now.toISOString() } }
  }

  private async messageRun(ctx: ActionContext): Promise<ActionResult> {
    const previous = parseOutput(ctx.step.output)
    if (previous?.sentAt) return { status: 'done', note: this.sentNote(ctx), output: previous }
    if (previous?.approvedAt) return this.sendScheduled(ctx, previous)
    const { name, leader, person } = await this.names(ctx.request)
    if (!name)
      return {
        status: 'waiting',
        note: 'Espera o cadastro da pessoa.',
        wakeAt: new Date(ctx.now.getTime() + DAY),
      }
    const company = companyOf(person?.workEmail)
    const document = this.documentFor(ctx, company)
    if (!document) {
      return { status: 'skipped', note: 'O modelo não tem o texto desta mensagem.' }
    }
    const meetings = document.body.includes(FIRST_DAY_AGENDA) ? await this.firstDayMeetings(ctx.request) : []
    if (meetings === 'not_booked') {
      return {
        status: 'waiting',
        note: 'Espera as reuniões da primeira semana na agenda.',
        wakeAt: new Date(ctx.now.getTime() + DAY),
      }
    }
    const agenda = firstDayAgenda(meetings, ctx.request.anchorDate, this.timeZone)
    const draft = fillTemplate(document.body, {
      name,
      leader,
      company,
      agenda,
      startLabel: ctx.request.anchorDate ? dayLabel(ctx.request.anchorDate, this.timeZone) : null,
      workEmail: person?.workEmail ?? null,
      startDate: ctx.request.anchorDate,
      slackSignupUrl: this.deps.slackSignupUrl ?? null,
    })
    if (PLACEHOLDER.test(draft)) {
      if (ctx.step.approval) {
        return {
          status: 'done',
          note: 'O texto do modelo tem um trecho para completar. Complete aqui na mensagem ou no modelo.',
          output: { draft, sentAt: null, needsText: true },
        }
      }
      return {
        status: 'waiting',
        note: 'O texto do modelo tem um trecho para completar. Complete no modelo de admissão.',
        wakeAt: new Date(ctx.now.getTime() + DAY),
      }
    }
    if (ctx.step.approval) {
      return { status: 'done', note: this.readyNote(ctx), output: { draft, sentAt: null, agenda } }
    }
    if (ctx.step.definition.action !== JOURNEY_MESSAGE) {
      return {
        status: 'waiting',
        note: 'Esta etapa manda mensagem para fora e precisa da aprovação de Gente no modelo.',
      }
    }
    return this.sendMessage(ctx, draft)
  }

  private sentNote(ctx: ActionContext): string {
    const action = ctx.step.definition.action
    if (action === JOURNEY_EMAIL) return 'Mandado por e-mail.'
    if (action === JOURNEY_LEADER) return 'Liderança avisada no Slack.'
    return 'Mandada no Slack.'
  }

  private readyNote(ctx: ActionContext): string {
    const action = ctx.step.definition.action
    const approver = ctx.step.approval === 'payroll' ? 'o DP' : 'Gente'
    if (action === JOURNEY_EMAIL) return `E-mail pronto para ${approver} aprovar.`
    if (action === JOURNEY_LEADER) return `Lembrete à liderança pronto para ${approver} aprovar.`
    return 'Mensagem pronta para Gente aprovar.'
  }

  private async emailApproved(ctx: ActionContext): Promise<Partial<ActionResult> | undefined> {
    const previous = parseOutput(ctx.step.output)
    if (!previous?.draft) return undefined
    if (previous.sentAt) return { note: 'Aprovado e mandado por e-mail.', output: previous }
    unfinished(previous.draft)
    if (previous.draft.includes(PAY)) {
      return this.manual(
        previous.draft,
        'Não há canal com a pessoa. O valor da proposta está no cadastro, com acesso de remuneração.',
      )
    }
    const approved = { ...previous, approvedAt: ctx.now.toISOString() }
    return this.sendScheduled(ctx, approved)
  }

  private async sendScheduled(ctx: ActionContext, approved: JourneyOutput): Promise<ActionResult> {
    const moment = scheduledEmail(ctx.step.definition) ? sendMoment(ctx.step.dueDate, this.timeZone) : null
    if (moment && moment > ctx.now) {
      return {
        status: 'waiting',
        note: `Aprovado. Sai em ${sendMomentText(moment, this.timeZone)}.`,
        output: approved,
        wakeAt: moment,
      }
    }
    const current = await this.withCurrentAgenda(ctx.request, approved)
    if (!current?.draft) {
      return this.manual(
        approved.draft ?? '',
        'A agenda do primeiro dia ficou sem reunião, e o e-mail não saiu.',
      )
    }
    if (!(await this.deliver(ctx.request, ctx.step, current.draft))) {
      return this.manual(current.draft, 'Não há canal com a pessoa.')
    }
    return {
      status: 'done',
      note: 'Aprovado e mandado por e-mail.',
      output: { ...current, sentAt: ctx.now.toISOString() },
    }
  }

  private async leaderApproved(ctx: ActionContext): Promise<Partial<ActionResult> | undefined> {
    const previous = parseOutput(ctx.step.output)
    if (!previous?.draft) return undefined
    unfinished(previous.draft)
    const { leaderId } = await this.names(ctx.request)
    const sent = await this.dm(leaderId, previous.draft)
    if (!sent) return this.manual(previous.draft, 'O Slack não achou a liderança.')
    return {
      note: 'Aprovado; liderança avisada no Slack.',
      output: { ...previous, sentAt: ctx.now.toISOString() },
    }
  }

  private async sendWithPay(
    viewer: Viewer,
    request: FlowRequest,
    step: FlowStep,
    text: string,
  ): Promise<boolean> {
    if (!request.personId || !applicationOf(request.subjectRef) || !this.deps.hires) return false
    let salary: string | null
    try {
      salary = await this.deps.core.readField(viewer, request.personId, 'salary', PAY_PURPOSE)
    } catch {
      return false
    }
    return this.deliver(request, step, text, salary)
  }

  private async deliver(
    request: FlowRequest,
    step: FlowStep,
    text: string,
    salary: string | null = null,
  ): Promise<boolean> {
    const applicationId = applicationOf(request.subjectRef)
    if (!applicationId || !this.deps.hires) return false
    try {
      await this.deps.hires.message(applicationId, {
        subject: emailSubject(step.definition.name),
        body: withPay(text, salary),
      })
      return true
    } catch {
      return false
    }
  }

  private async messageApproved(ctx: ActionContext): Promise<Partial<ActionResult> | undefined> {
    const previous = parseOutput(ctx.step.output)
    if (!previous?.draft) return undefined
    unfinished(previous.draft)
    const sent = await this.toPerson(ctx, previous.draft)
    if (!sent) return this.manual(previous.draft, PERSON_UNREACHABLE)
    return { note: `Aprovada. ${sentBy[sent]}`, output: { ...previous, sentAt: ctx.now.toISOString() } }
  }

  private invite(ctx: ActionContext, name: string, leader: string | null): string {
    const document = this.documentFor(ctx)
    const body = document
      ? fillTemplate(document.body, { name, leader })
      : `Oi, ${name}! Como está sendo este começo? São 4 perguntas rápidas, e as respostas vão para o time de Gente e para a sua liderança.`
    return `${body}\n${this.checkinUrl()}`
  }

  private async checkinRun(ctx: ActionContext): Promise<ActionResult> {
    const previous = parseOutput(ctx.step.output) ?? { draft: null, sentAt: null }
    if (previous.answers) {
      const reading = previous.reading ?? (await this.read(ctx.request, previous.answers))
      return {
        status: 'done',
        note: reading.concern ? `Resposta com alerta: ${reading.summary}` : 'Respondeu, sem sinal de alerta.',
        output: { ...previous, reading },
      }
    }
    if (previous.sentAt) {
      if (!previous.remindedAt) {
        const { name } = await this.names(ctx.request)
        await this.dm(
          ctx.request.personId,
          `Oi, ${name ?? ''}! Ainda dá tempo de responder as perguntas da integração: ${this.checkinUrl()}`,
        )
        return {
          status: 'waiting',
          note: 'Lembrete mandado; espera a resposta.',
          output: { ...previous, remindedAt: ctx.now.toISOString() },
          wakeAt: new Date(ctx.now.getTime() + REMIND_AFTER_DAYS * DAY),
        }
      }
      return {
        status: 'done',
        note: 'Sem resposta depois do lembrete.',
        output: { ...previous, noAnswer: true },
      }
    }
    const { name, leader } = await this.names(ctx.request)
    if (!name)
      return {
        status: 'waiting',
        note: 'Espera o cadastro da pessoa.',
        wakeAt: new Date(ctx.now.getTime() + DAY),
      }
    const draft = this.invite(ctx, name, leader)
    if (ctx.step.approval) {
      return { status: 'done', note: 'Convite pronto para Gente aprovar.', output: { draft, sentAt: null } }
    }
    const sent = await this.toPerson(ctx, draft)
    if (!sent) return this.manual(draft, PERSON_UNREACHABLE)
    return {
      status: 'waiting',
      note: 'Convite mandado; espera a resposta.',
      output: { draft, sentAt: ctx.now.toISOString() },
      wakeAt: new Date(ctx.now.getTime() + REMIND_AFTER_DAYS * DAY),
    }
  }

  private async checkinApproved(ctx: ActionContext): Promise<Partial<ActionResult> | undefined> {
    const previous = parseOutput(ctx.step.output)
    if (!previous?.draft) return undefined
    unfinished(previous.draft)
    const sent = await this.toPerson(ctx, previous.draft)
    if (!sent) return this.manual(previous.draft, PERSON_UNREACHABLE)
    return {
      status: 'waiting',
      note: 'Convite aprovado e mandado; espera a resposta.',
      output: { ...previous, sentAt: ctx.now.toISOString() },
      wakeAt: new Date(ctx.now.getTime() + REMIND_AFTER_DAYS * DAY),
    }
  }

  private async read(request: FlowRequest, answers: z.infer<typeof answersSchema>): Promise<CheckinReading> {
    const fallback = ruleReading(answers)
    const { gateway, actions } = this.deps
    if (!gateway || !actions) return fallback
    const lines = checkinQuestions.map((question) =>
      question.kind === 'scale'
        ? `${question.text} ${answers.values[question.key] ?? 'no answer'}/5`
        : `${question.text} ${answers.text?.trim() || 'no answer'}`,
    )
    const reading = await runAgentStep(gateway, actions, {
      agent: AGENT,
      action: 'read_checkin',
      subjectRef: requestRef(request.id),
      recordedInput: { values: answers.values, text: answers.text ? answers.text.length : 0 },
      recordedOutput: (result) => ({ concern: result.concern }),
      call: {
        feature: 'onboarding_checkin_reading',
        system: readingSystem,
        prompt: `<answers>\n${lines.join('\n')}\n</answers>`,
        schema: readingSchema,
        effort: 'low',
        maxTokens: 800,
      },
    }).catch(() => null)
    if (!reading) return fallback
    return { ...reading, concern: reading.concern || fallback.concern }
  }

  private checkinBefore(steps: readonly FlowStep[], step: FlowStep): FlowStep | undefined {
    return steps
      .filter(
        (candidate) => candidate.definition.action === JOURNEY_CHECKIN && candidate.position < step.position,
      )
      .sort((a, b) => b.position - a.position)[0]
  }

  private async reviewRun(ctx: ActionContext): Promise<ActionResult> {
    const previous = parseOutput(ctx.step.output)
    if (previous?.sentAt) return { status: 'done', note: 'Liderança avisada.', output: previous }
    const checkin = this.checkinBefore(await this.deps.engine.stepsOf(ctx.request.id), ctx.step)
    if (!checkin || checkin.status === 'skipped') {
      return { status: 'skipped', note: 'Não houve check-in antes desta etapa.' }
    }
    if (checkin.status !== 'done') {
      return {
        status: 'waiting',
        note: `Espera a resposta de ${checkin.definition.name.toLowerCase()}.`,
        wakeAt: new Date(ctx.now.getTime() + DAY),
      }
    }
    const answer = parseOutput(checkin.output)
    if (answer?.noAnswer) {
      return { status: 'skipped', note: 'A pessoa não respondeu; fica para a conversa da liderança.' }
    }
    const reading = answer?.reading
    if (!reading?.concern) return { status: 'skipped', note: 'Tudo bem na resposta; nada a fazer.' }
    const { name, leader, leaderId } = await this.names(ctx.request)
    if (!leaderId) return { status: 'waiting', note: 'A pessoa ainda não tem liderança no cadastro.' }
    const draft = [
      `Oi, ${leader ?? ''}! ${name ?? 'A pessoa nova'} respondeu o check-in da integração e vale uma conversa nesta semana.`,
      reading.summary,
      reading.suggestion ? `Sugestão: ${reading.suggestion}` : null,
    ]
      .filter(Boolean)
      .join('\n')
    if (ctx.step.approval) {
      return {
        status: 'done',
        note: `Alerta: ${reading.summary} Aviso à liderança pronto para Gente aprovar.`,
        output: { draft, sentAt: null, reading },
      }
    }
    const sent = await this.dm(leaderId, draft)
    if (!sent) return this.manual(draft, 'O Slack não achou a liderança.')
    return {
      status: 'done',
      note: 'Liderança avisada no Slack.',
      output: { draft, sentAt: ctx.now.toISOString(), reading },
    }
  }

  private async reviewApproved(ctx: ActionContext): Promise<Partial<ActionResult> | undefined> {
    const previous = parseOutput(ctx.step.output)
    if (!previous?.draft) return undefined
    unfinished(previous.draft)
    const { leaderId } = await this.names(ctx.request)
    const sent = await this.dm(leaderId, previous.draft)
    if (!sent) return this.manual(previous.draft, 'O Slack não achou a liderança.')
    return {
      note: 'Aprovado; liderança avisada no Slack.',
      output: { ...previous, sentAt: ctx.now.toISOString() },
    }
  }

  private async handoverRun(ctx: ActionContext): Promise<ActionResult> {
    const steps = await this.deps.engine.stepsOf(ctx.request.id)
    const readings = steps
      .filter((step) => step.definition.action === JOURNEY_CHECKIN)
      .map((step) => parseOutput(step.output)?.reading)
      .filter((reading): reading is CheckinReading => Boolean(reading))
    const alerts = readings.filter((reading) => reading.concern).length
    return {
      status: 'done',
      note:
        alerts > 0
          ? `Integração encerrada com ${alerts} alerta${alerts === 1 ? '' : 's'}. A Experiência segue com a liderança.`
          : 'Integração encerrada sem alerta. A Experiência segue com a liderança.',
    }
  }

  actions(): FlowAction[] {
    return [
      {
        key: JOURNEY_MESSAGE,
        name: 'Mandar a mensagem da integração',
        run: (ctx) => this.messageRun(ctx),
        approved: (ctx) => this.messageApproved(ctx),
      },
      {
        key: JOURNEY_CHECKIN,
        name: 'Mandar o check-in da integração',
        run: (ctx) => this.checkinRun(ctx),
        approved: (ctx) => this.checkinApproved(ctx),
      },
      {
        key: JOURNEY_REVIEW,
        name: 'Ler o check-in e avisar a liderança',
        run: (ctx) => this.reviewRun(ctx),
        approved: (ctx) => this.reviewApproved(ctx),
      },
      { key: JOURNEY_HANDOVER, name: 'Passar para a Experiência', run: (ctx) => this.handoverRun(ctx) },
      {
        key: JOURNEY_EMAIL,
        name: 'Escrever o e-mail da admissão',
        run: (ctx) => this.messageRun(ctx),
        approved: (ctx) => this.emailApproved(ctx),
      },
      {
        key: JOURNEY_LEADER,
        name: 'Lembrar a liderança',
        run: (ctx) => this.messageRun(ctx),
        approved: (ctx) => this.leaderApproved(ctx),
      },
    ]
  }

  async onJourney(personId: string): Promise<boolean> {
    const requests = await this.deps.engine.openOfPerson('admission', personId)
    for (const request of requests) {
      const steps = await this.deps.engine.stepsOf(request.id)
      const arrived = steps.find((step) => step.definition.action === 'complete_admission')?.status === 'done'
      const handover = steps.find((step) => step.definition.action === JOURNEY_HANDOVER)
      if (arrived && handover && handover.status !== 'done' && handover.status !== 'skipped') return true
    }
    return false
  }

  async mine(viewer: Viewer) {
    const requests = await this.deps.engine.openOfPerson('admission', viewer.personId)
    const messages: { key: string; name: string; sentAt: string; text: string }[] = []
    const checkins: { requestId: string; key: string; name: string }[] = []
    for (const request of requests) {
      for (const step of await this.deps.engine.stepsOf(request.id)) {
        const output = parseOutput(step.output)
        if (!output?.sentAt) continue
        if (step.definition.action === JOURNEY_MESSAGE && output.draft) {
          messages.push({
            key: step.key,
            name: step.definition.name,
            sentAt: output.sentAt,
            text: output.draft,
          })
        }
        if (step.definition.action === JOURNEY_CHECKIN && step.status === 'waiting' && !output.answers) {
          checkins.push({ requestId: request.id, key: step.key, name: step.definition.name })
        }
      }
    }
    messages.sort((a, b) => a.sentAt.localeCompare(b.sentAt))
    return { messages, checkins, questions: checkinQuestions }
  }

  async approve(viewer: Viewer, requestId: string, key: string, body: unknown): Promise<void> {
    const parsed = approvalTextSchema.safeParse(body ?? {})
    if (!parsed.success) throw new JourneyError('invalid_input', 'the message is empty or too long')
    const request = await this.deps.engine.requestOf(requestId)
    if (request?.kind !== 'admission') throw new JourneyError('not_found', 'request not found')
    const step = (await this.deps.engine.stepsOf(requestId)).find((candidate) => candidate.key === key)
    if (!step || !journeyActions.includes(step.definition.action ?? '')) {
      throw new JourneyError('not_found', 'step not found')
    }
    const payrollStep = step.definition.approval === 'payroll' && viewer.roles.includes('payroll')
    if (!isPeopleTeam(viewer) && !payrollStep)
      throw new JourneyError('forbidden', 'only the people team approves the journey')
    const text = parsed.data.text
    if (step.status === 'waiting' && text !== null && scheduledFor(step)) {
      await this.editScheduled(requestId, key, text)
      return
    }
    if (step.status !== 'awaiting_approval')
      throw new JourneyError('invalid_state', 'the step is not waiting')
    if (text !== null) {
      if (PLACEHOLDER.test(text))
        throw new JourneyError('invalid_input', 'the message still has a part to complete')
      const draft =
        step.definition.action === JOURNEY_CHECKIN && !text.includes(this.checkinUrl())
          ? `${text}\n${this.checkinUrl()}`
          : text
      await this.deps.engine.patchStep(requestId, key, (current) => {
        const output = parseOutput(current.output)
        if (current.status !== 'awaiting_approval' || !output) return undefined
        return { output: { ...output, draft, needsText: false } }
      })
    }
    if (step.definition.action === JOURNEY_EMAIL) {
      const current = (await this.deps.engine.stepsOf(requestId)).find((candidate) => candidate.key === key)
      const draft = parseOutput(current?.output)?.draft
      if (
        draft?.includes(PAY) &&
        !PLACEHOLDER.test(draft) &&
        (await this.sendWithPay(viewer, request, step, draft))
      ) {
        const sentAt = new Date().toISOString()
        await this.deps.engine.patchStep(requestId, key, (latest) => {
          const output = parseOutput(latest.output)
          if (latest.status !== 'awaiting_approval' || !output) return undefined
          return { output: { ...output, sentAt } }
        })
      }
    }
    await this.deps.engine.approveStep(viewer, requestId, key)
  }

  private async editScheduled(requestId: string, key: string, text: string): Promise<void> {
    if (PLACEHOLDER.test(text))
      throw new JourneyError('invalid_input', 'the message still has a part to complete')
    let changed = false
    await this.deps.engine.patchStep(requestId, key, (current) => {
      const output = parseOutput(current.output)
      if (current.status !== 'waiting' || !output || !scheduledFor(current)) return undefined
      changed = true
      return { output: { ...output, draft: text } }
    })
    if (!changed) throw new JourneyError('invalid_state', 'the e-mail already went out')
  }

  async answer(viewer: Viewer, requestId: string, key: string, body: unknown, now: Date): Promise<void> {
    const parsed = answerInputSchema.safeParse(body)
    if (!parsed.success) throw new JourneyError('invalid_input', 'the answers are incomplete')
    const request = await this.deps.engine.requestOf(requestId)
    if (request?.kind !== 'admission') throw new JourneyError('not_found', 'check-in not found')
    if (request.personId !== viewer.personId) throw new JourneyError('forbidden', 'not your check-in')
    let accepted = false
    await this.deps.engine.patchStep(requestId, key, (step) => {
      const output = parseOutput(step.output)
      if (step.definition.action !== JOURNEY_CHECKIN || step.status !== 'waiting') return undefined
      if (!output?.sentAt || output.answers) return undefined
      accepted = true
      return {
        output: {
          ...output,
          answers: {
            values: parsed.data.values,
            text: parsed.data.text || null,
            answeredAt: now.toISOString(),
          },
        },
      }
    })
    if (!accepted) throw new JourneyError('invalid_state', 'this check-in is not open')
    await this.deps.engine.wake(requestId, key)
  }
}
