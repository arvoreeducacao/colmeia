import { z } from 'zod'
import { type ChartArea, orgChartSchema } from '../../../../src/org/chart.js'
import {
  type Question,
  questionKinds,
  questionSchema,
  type SurveyInput,
  type SurveyKind,
  surveyKinds,
} from '../../../../src/pulse/model.js'
import { fetchJsonOr } from '../../api/fetch-json.js'
import { type ViewScope, withScope } from '../../app/team-scope.js'
import type { Session } from '../../session/session.js'

const dev = import.meta.env.DEV
const examples = () => import('./climate-example.js')

export const pulsePath = '/api/pulse/surveys'
export const surveyPath = (id: string) => `${pulsePath}/${encodeURIComponent(id)}`

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
export const surveyStatuses = ['draft', 'open', 'closed'] as const
export type SurveyStatus = (typeof surveyStatuses)[number]

const countsSchema = z.object({
  invited: z.number().int(),
  unreachable: z.number().int(),
  waiting: z.number().int(),
  answering: z.number().int(),
  answered: z.number().int(),
})

export const surveySummarySchema = z.object({
  id: z.string(),
  kind: z.enum(surveyKinds),
  name: z.string(),
  status: z.enum(surveyStatuses),
  opensOn: calendarDate,
  closesOn: calendarDate,
  closedAt: z.string().nullable().default(null),
  teamIds: z.array(z.string()).nullable(),
  questionCount: z.number().int(),
  themesAt: z.string().nullable(),
  counts: countsSchema,
})
export type SurveySummary = z.infer<typeof surveySummarySchema>

const planSchema = z.object({
  toInvite: z.number().int(),
  reminders: z.array(z.object({ on: calendarDate, count: z.number().int() })),
  reminded: z.number().int(),
  closingDay: calendarDate,
})
export type SurveyPlan = z.infer<typeof planSchema>

export const surveyDetailSchema = surveySummarySchema.extend({
  plan: planSchema.nullable().default(null),
  questions: z.array(questionSchema),
  createdBy: z.object({ id: z.string(), name: z.string() }).nullable(),
  createdAt: z.string(),
  openedAt: z.string().nullable(),
  canEdit: z.boolean(),
  canOpen: z.boolean(),
  canClose: z.boolean(),
})
export type SurveyDetail = z.infer<typeof surveyDetailSchema>

export const statsSchema = z.object({
  mean: z.number(),
  favorable: z.number(),
  unfavorable: z.number(),
  score: z.number().nullable(),
  distribution: z.record(z.string(), z.number()),
})
export type QuestionStats = z.infer<typeof statsSchema>

const groupQuestionSchema = z.object({
  key: z.string(),
  kind: z.enum(questionKinds),
  text: z.string(),
  topic: z.string().nullable(),
  answered: z.number().int(),
  stats: statsSchema.nullable(),
})
export type GroupQuestion = z.infer<typeof groupQuestionSchema>

export const themeTones = ['positive', 'mixed', 'negative'] as const
const themeSchema = z.object({
  title: z.string(),
  summary: z.string(),
  tone: z.enum(themeTones),
  answers: z.number().int(),
})
export type Theme = z.infer<typeof themeSchema>

const groupSchema = z.object({
  key: z.string(),
  team: z.object({ id: z.string(), name: z.string(), parentId: z.string().nullable() }).nullable(),
  invited: z.number().int(),
  answered: z.number().int(),
  participation: z.number().nullable(),
  questions: z.array(groupQuestionSchema),
  themes: z.object({ readAt: z.string(), answers: z.number().int(), items: z.array(themeSchema) }).nullable(),
})
export type ResultGroup = z.infer<typeof groupSchema>

const participationSchema = z.object({
  key: z.string(),
  team: z.object({ id: z.string(), name: z.string(), parentId: z.string().nullable() }).nullable(),
  invited: z.number().int(),
  answered: z.number().int(),
})
export type GroupParticipation = z.infer<typeof participationSchema>

const identifiedSchema = z.object({
  person: z.object({ id: z.string(), name: z.string() }).nullable(),
  team: z.string().nullable(),
  answers: z.array(z.object({ key: z.string(), value: z.number().nullable(), text: z.string().nullable() })),
})
export type IdentifiedAnswer = z.infer<typeof identifiedSchema>

export const resultsSchema = z.object({
  survey: surveySummarySchema,
  minGroupSize: z.number().int(),
  groups: z.array(groupSchema),
  participation: z.array(participationSchema).default([]),
  hiddenGroups: z.number().int(),
  identified: z.array(identifiedSchema).nullable(),
})
export type SurveyResults = z.infer<typeof resultsSchema>

export const modelSchema = z.object({
  kind: z.enum(surveyKinds),
  questions: z.array(questionSchema),
  minGroupSize: z.number().int(),
})
export type SurveyModel = z.infer<typeof modelSchema>

export type TeamOption = {
  id: string
  name: string
  depth: number
  parentId: string | null
  headcount: number
}

export const managesClimate = (session: Session) =>
  session.roles.some((role) => role === 'people_team' || role === 'admin')

export const readsIdentified = (session: Session) => session.roles.includes('people_team')

export const teamClimatePath = '/me/team/climate'
export const climateBase = (scope: ViewScope) => (scope === 'team' ? teamClimatePath : '/climate')

export const loadSurveys =
  (session: Session, scope: ViewScope = 'all') =>
  (signal: AbortSignal) =>
    fetchJsonOr(withScope(pulsePath, scope), z.array(surveySummarySchema), {
      signal,
      fallback: dev ? async () => (await examples()).exampleSurveys(session) : undefined,
    })

export const loadSurvey =
  (id: string, session: Session, scope: ViewScope = 'all') =>
  (signal: AbortSignal) =>
    fetchJsonOr(withScope(surveyPath(id), scope), surveyDetailSchema, {
      signal,
      fallback: dev ? async () => (await examples()).exampleSurvey(id, session) : undefined,
    })

export const loadResults =
  (id: string, session: Session, scope: ViewScope = 'all') =>
  (signal: AbortSignal) =>
    fetchJsonOr(withScope(`${surveyPath(id)}/results`, scope), resultsSchema, {
      signal,
      fallback: dev ? async () => (await examples()).exampleResults(id, session) : undefined,
    })

export function teamOptions(
  areas: readonly ChartArea[],
  depth = 0,
  parentId: string | null = null,
): TeamOption[] {
  return areas.flatMap((area) => [
    { id: area.id, name: area.name, depth, parentId, headcount: area.headcount },
    ...teamOptions(area.areas, depth + 1, area.id),
  ])
}

export function coveredTeams(teams: readonly TeamOption[], chosen: readonly string[]): Set<string> {
  const parents = new Map(teams.map((team) => [team.id, team.parentId]))
  const picked = new Set(chosen)
  const covered = new Set<string>()
  for (const team of teams) {
    let current = team.parentId
    const seen = new Set<string>()
    while (current && !seen.has(current)) {
      if (picked.has(current)) {
        covered.add(team.id)
        break
      }
      seen.add(current)
      current = parents.get(current) ?? null
    }
  }
  return covered
}

export function toggleTeam(
  teams: readonly TeamOption[],
  chosen: readonly string[],
  id: string,
  on: boolean,
): string[] {
  if (!on) return chosen.filter((teamId) => teamId !== id)
  const next = [...chosen.filter((teamId) => teamId !== id), id]
  const covered = coveredTeams(teams, next)
  return next.filter((teamId) => !covered.has(teamId))
}

export type Organization = { teams: TeamOption[]; headcount: number }

export const loadOrganization = (signal: AbortSignal): Promise<Organization> =>
  fetchJsonOr('/api/org/chart', orgChartSchema, {
    signal,
    fallback: dev ? async () => (await examples()).exampleChart() : undefined,
  }).then((chart) => ({ teams: teamOptions(chart.areas), headcount: chart.headcount }))

export const loadTeams = (signal: AbortSignal) => loadOrganization(signal).then((org) => org.teams)

export class ClimateRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
  ) {
    super(`climate request failed with ${status}`)
  }
}

export const isForbidden = (error: unknown) =>
  error instanceof Error && 'status' in error && error.status === 403

async function send<Schema extends z.ZodType>(
  method: 'POST' | 'PUT' | 'DELETE',
  path: string,
  schema: Schema,
  payload: unknown,
  fetcher: typeof fetch,
): Promise<z.infer<Schema>> {
  const response = await fetcher(path, {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json' },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: unknown } | null
    throw new ClimateRequestError(response.status, typeof body?.error === 'string' ? body.error : null)
  }
  return schema.parse(await response.json())
}

export const createSurvey = (input: SurveyInput, fetcher: typeof fetch = fetch) =>
  send('POST', pulsePath, surveyDetailSchema, input, fetcher)

export const updateSurvey = (id: string, input: SurveyInput, fetcher: typeof fetch = fetch) =>
  send('PUT', surveyPath(id), surveyDetailSchema, input, fetcher)

export const deleteSurvey = (id: string, fetcher: typeof fetch = fetch) =>
  send('DELETE', surveyPath(id), z.object({ ok: z.boolean() }), undefined, fetcher)

export const openSurvey = (id: string, fetcher: typeof fetch = fetch) =>
  send('POST', `${surveyPath(id)}/open`, surveyDetailSchema, {}, fetcher)

export const closeSurvey = (id: string, fetcher: typeof fetch = fetch) =>
  send('POST', `${surveyPath(id)}/close`, surveyDetailSchema, {}, fetcher)

export const refreshThemes = (id: string, fetcher: typeof fetch = fetch) =>
  send('POST', `${surveyPath(id)}/themes`, z.object({ status: z.literal('reading') }), {}, fetcher)

export const proposalPath = '/api/pulse/proposals'

const proposedThemeSchema = z.object({
  topic: z.string(),
  reason: z.string().nullable(),
  questions: z.array(questionSchema),
})
export type ProposedTheme = z.infer<typeof proposedThemeSchema>

export const proposalSchema = z.object({
  source: z.enum(['agent', 'model']),
  kind: z.enum(surveyKinds),
  kindReason: z.string().nullable(),
  name: z.string(),
  objective: z.string().nullable(),
  themes: z.array(proposedThemeSchema),
  closing: z.array(questionSchema),
  teamIds: z.array(z.string()).nullable().default(null),
  audienceReason: z.string().nullable().default(null),
  opensOn: calendarDate,
  closesOn: calendarDate,
  minGroupSize: z.number().int(),
})
export type SurveyProposal = z.infer<typeof proposalSchema>

export type ProposalInput = { kind: SurveyKind | null; objective: string | null }

export type QuestionInput = {
  kind: SurveyKind
  objective: string | null
  topic: string | null
  current: string | null
  instruction: string | null
  existing: Question[]
}

async function proposeLive(path: string, payload: unknown, fetcher: typeof fetch) {
  return send('POST', path, z.unknown(), payload, fetcher)
}

export async function proposeSurvey(
  input: ProposalInput,
  fetcher: typeof fetch = fetch,
): Promise<SurveyProposal> {
  try {
    return proposalSchema.parse(await proposeLive(proposalPath, input, fetcher))
  } catch (error) {
    if (!dev || (error instanceof ClimateRequestError && error.status < 500)) throw error
    return (await examples()).exampleProposal(input)
  }
}

export async function proposeQuestion(
  input: QuestionInput,
  fetcher: typeof fetch = fetch,
): Promise<Question> {
  try {
    return questionSchema.parse(await proposeLive(`${proposalPath}/question`, input, fetcher))
  } catch (error) {
    if (!dev || (error instanceof ClimateRequestError && error.status < 500)) throw error
    return (await examples()).exampleQuestion(input)
  }
}
