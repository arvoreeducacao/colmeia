import { randomUUID } from 'node:crypto'
import type { AgentActionLog } from '../agents/actions.js'
import { type ModelGateway, ModelGatewayError } from '../agents/gateway.js'
import { COMPANY_GROUP, MIN_GROUP_SIZE, shownGroups } from '../core/groups.js'
import { isLeaderOf } from '../core/org.js'
import type { CoreStore } from '../core/store.js'
import type { Person, Team, Viewer } from '../core/types.js'
import { localDate } from '../flows/engine.js'
import { addDays } from '../flows/model.js'
import type { Reader } from '../security/audit.js'
import type { FieldVault, SealedRef } from '../security/vault.js'
import type { HandlerResult } from '../slack/door.js'
import type { SlackThreads } from '../slack/threads.js'
import type { SlackDirect } from '../slack/web-api.js'
import { MAX_CONVERSATION_TURNS, MAX_CORRECTIONS, readTurn, type TurnReading } from './conversation.js'
import {
  answerOf,
  type Draft,
  draftSchema,
  emptyDraft,
  hasAnything,
  INVITES_PER_TICK,
  pendingQuestions,
  type Question,
  questionStats,
  REMIND_AFTER_DAYS,
  type SurveyInput,
  type SurveyKind,
  starterQuestions,
  surveyInputSchema,
  type Themes,
  themesSchema,
} from './model.js'
import {
  modelProposal,
  proposalRequestSchema,
  proposeSurvey,
  questionRequestSchema,
  writeQuestion,
} from './proposer.js'
import { AGENT, parseWithoutAgent, readThemes } from './reader.js'
import {
  askAbout,
  confirmMessage,
  openingMessage,
  PULSE_PREFIX,
  pulseText,
  questionsMessage,
  summaryLines,
} from './slack.js'
import type { InviteRow, InviteStatus, PulseStore, SurveyRow } from './store.js'

export type PulseErrorCode =
  'not_found' | 'forbidden' | 'invalid_state' | 'invalid_input' | 'audience_too_small' | 'agent_unavailable'

export class PulseError extends Error {
  constructor(
    readonly code: PulseErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'PulseError'
  }
}

export type PulseSlack = { direct: SlackDirect; threads: Pick<SlackThreads, 'link'> }

export type PulseDeps = {
  store: PulseStore
  core: CoreStore
  vault: FieldVault
  gateway: ModelGateway
  actions: AgentActionLog
  slack?: PulseSlack | null
  baseUrl: string
  now?: () => Date
  timeZone?: string
  personBrief?: (personId: string) => Promise<string | null>
}

const DRAFT_FIELD = 'pulse_draft'
const ANSWER_FIELD = 'pulse_answer'
const THEMES_FIELD = 'pulse_themes'
const talking: InviteStatus[] = ['asked', 'answering', 'confirming']
const agentReader = (purpose: string): Reader => ({ agent: AGENT, purpose })
const shortError = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300)
const firstName = (person: Pick<Person, 'name' | 'preferredName'>) =>
  (person.preferredName ?? person.name).trim().split(/\s+/)[0] ?? person.name

type Scope = { all: boolean; teams: Set<string> }

export const surveyViews = ['all', 'team'] as const
export type SurveyView = (typeof surveyViews)[number]

function descendants(teams: readonly Team[], roots: Iterable<string>): Set<string> {
  const found = new Set(roots)
  let grew = true
  while (grew) {
    grew = false
    for (const team of teams) {
      if (team.parentId && found.has(team.parentId) && !found.has(team.id)) {
        found.add(team.id)
        grew = true
      }
    }
  }
  return found
}

export function reminderDay(askedOn: string, closesOn: string): string | null {
  const lastCall = addDays(closesOn, -1)
  const [day = lastCall] = [addDays(askedOn, REMIND_AFTER_DAYS), lastCall].sort()
  return day > askedOn ? day : null
}

function ancestry(teams: ReadonlyMap<string, Team>, teamId: string | null): string[] {
  const keys = [COMPANY_GROUP]
  const seen = new Set<string>()
  let current = teamId ? teams.get(teamId) : undefined
  while (current && !seen.has(current.id)) {
    keys.push(current.id)
    seen.add(current.id)
    current = current.parentId ? teams.get(current.parentId) : undefined
  }
  return keys
}

export class PulseService {
  private readonly now: () => Date
  private readonly timeZone: string
  private ticking = false
  private ticker: NodeJS.Timeout | null = null

  constructor(private readonly deps: PulseDeps) {
    this.now = deps.now ?? (() => new Date())
    this.timeZone = deps.timeZone ?? 'America/Sao_Paulo'
  }

  today(): string {
    return localDate(this.now(), this.timeZone)
  }

  private draftRef(invite: Pick<InviteRow, 'id' | 'personId'>): SealedRef {
    return {
      subject: { kind: 'person', id: invite.personId },
      field: DRAFT_FIELD,
      tier: 'development',
      scope: invite.id,
    }
  }

  private answerRef(surveyId: string, answerId: string): SealedRef {
    return {
      subject: { kind: 'survey', id: surveyId },
      field: ANSWER_FIELD,
      tier: 'development',
      scope: answerId,
    }
  }

  private themesRef(surveyId: string, groupKey: string): SealedRef {
    return {
      subject: { kind: 'survey', id: surveyId },
      field: THEMES_FIELD,
      tier: 'development',
      scope: groupKey,
    }
  }

  private surveyUrl(id: string): string {
    return `${this.deps.baseUrl.replace(/\/$/, '')}/climate/surveys/${id}`
  }

  private requireManager(viewer: Viewer): void {
    if (!viewer.roles.some((role) => role === 'people_team' || role === 'admin'))
      throw new PulseError('forbidden', 'only the people team manages climate surveys')
  }

  private async requireSurvey(id: string): Promise<SurveyRow> {
    const survey = await this.deps.store.survey(id)
    if (!survey) throw new PulseError('not_found', 'survey not found')
    return survey
  }

  private async scopeOf(viewer: Viewer, team = false): Promise<Scope> {
    if (!team && viewer.roles.includes('people_team')) return { all: true, teams: new Set() }
    const [teams, lines] = await Promise.all([this.deps.core.listTeams(), this.deps.core.reportingLines()])
    const led = teams.filter(
      (team) =>
        team.leadId !== null &&
        (team.leadId === viewer.personId || isLeaderOf(viewer.personId, team.leadId, lines)),
    )
    return {
      all: false,
      teams: descendants(
        teams,
        led.map((team) => team.id),
      ),
    }
  }

  private async audience(teamIds: readonly string[] | null): Promise<Person[]> {
    const today = this.today()
    const [people, teams] = await Promise.all([this.deps.core.listPeople(), this.deps.core.listTeams()])
    const inTeams = teamIds ? descendants(teams, teamIds) : null
    return people.filter(
      (person) =>
        (person.status === 'active' || person.status === 'onboarding') &&
        (!person.startDate || person.startDate <= today) &&
        (!inTeams || (person.teamId !== null && inTeams.has(person.teamId))),
    )
  }

  private async checkInput(body: unknown): Promise<SurveyInput & { questions: Question[] }> {
    const input = surveyInputSchema.parse(body)
    if (input.teamIds) {
      const known = new Set((await this.deps.core.listTeams()).map((team) => team.id))
      if (input.teamIds.some((id) => !known.has(id))) throw new PulseError('invalid_input', 'unknown team')
    }
    if ((await this.audience(input.teamIds)).length < MIN_GROUP_SIZE)
      throw new PulseError('audience_too_small', `the audience has fewer than ${MIN_GROUP_SIZE} people`)
    return { ...input, questions: input.questions ?? starterQuestions[input.kind] }
  }

  model(kind: SurveyKind) {
    return { kind, questions: starterQuestions[kind], minGroupSize: MIN_GROUP_SIZE }
  }

  proposedDates(kind: SurveyKind) {
    const weekend = (date: string) => [0, 6].includes(new Date(`${date}T12:00:00Z`).getUTCDay())
    let opensOn = addDays(this.today(), 1)
    while (weekend(opensOn)) opensOn = addDays(opensOn, 1)
    let closesOn = addDays(opensOn, kind === 'pulse' ? 4 : 11)
    while (weekend(closesOn)) closesOn = addDays(closesOn, -1)
    return { opensOn, closesOn }
  }

  async propose(viewer: Viewer, body: unknown) {
    this.requireManager(viewer)
    const input = proposalRequestSchema.parse(body)
    const teams = await this.deps.core.listTeams()
    const areas = teams.map((team) => ({ id: team.id, name: team.name, parentId: team.parentId }))
    const proposal = await proposeSurvey(this.deps.gateway, this.deps.actions, {
      ...input,
      areas,
      requestedBy: viewer.personId,
    }).catch((error: unknown) => {
      console.error('pulse proposal failed', shortError(error))
      return modelProposal(input.kind ?? 'survey', input.objective)
    })
    const tooSmall =
      proposal.teamIds !== null && (await this.audience(proposal.teamIds)).length < MIN_GROUP_SIZE
    const audience = tooSmall ? { teamIds: null, audienceReason: null } : {}
    return { ...proposal, ...audience, ...this.proposedDates(proposal.kind), minGroupSize: MIN_GROUP_SIZE }
  }

  async writeQuestion(viewer: Viewer, body: unknown) {
    this.requireManager(viewer)
    const input = questionRequestSchema.parse(body)
    return writeQuestion(this.deps.gateway, this.deps.actions, {
      ...input,
      requestedBy: viewer.personId,
    }).catch((error: unknown) => {
      console.error('pulse question failed', shortError(error))
      throw new PulseError('agent_unavailable', 'the agent did not answer')
    })
  }

  private async summary(survey: SurveyRow) {
    const counts = await this.deps.store.inviteCounts(survey.id)
    const count = (status: InviteStatus) =>
      counts.filter((row) => row.status === status).reduce((sum, row) => sum + row.count, 0)
    return {
      id: survey.id,
      kind: survey.kind,
      name: survey.name,
      status: survey.status,
      opensOn: survey.opensOn,
      closesOn: survey.closesOn,
      closedAt: survey.closedAt,
      teamIds: survey.teamIds,
      questionCount: survey.questions.length,
      themesAt: survey.themesAt,
      counts: {
        invited: counts.reduce((sum, row) => sum + row.count, 0),
        unreachable: count('unreachable'),
        waiting: count('pending') + count('asked'),
        answering: count('answering') + count('confirming'),
        answered: count('answered'),
      },
    }
  }

  async list(viewer: Viewer, view: SurveyView = 'all') {
    const manager = view === 'all' && viewer.roles.some((role) => role === 'people_team' || role === 'admin')
    const scope = manager ? null : await this.scopeOf(viewer, view === 'team')
    if (scope && scope.teams.size === 0) return []
    const surveys = await this.deps.store.surveys()
    const visible = manager ? surveys : surveys.filter((survey) => survey.status !== 'draft')
    return Promise.all(visible.map((survey) => this.summary(survey)))
  }

  async detail(viewer: Viewer, id: string, view: SurveyView = 'all') {
    const survey = await this.requireSurvey(id)
    const manager = view === 'all' && viewer.roles.some((role) => role === 'people_team' || role === 'admin')
    if (!manager) {
      const scope = await this.scopeOf(viewer, view === 'team')
      if (scope.teams.size === 0 || survey.status === 'draft')
        throw new PulseError('forbidden', 'the viewer does not follow climate surveys')
    }
    const creator = await this.deps.core.getPerson(survey.createdBy)
    return {
      ...(await this.summary(survey)),
      plan: await this.plan(survey),
      questions: survey.questions,
      createdBy: creator ? { id: creator.id, name: creator.name } : null,
      createdAt: survey.createdAt,
      openedAt: survey.openedAt,
      canEdit: manager && survey.status === 'draft',
      canOpen: manager && survey.status === 'draft',
      canClose: manager && survey.status === 'open',
    }
  }

  private async plan(survey: SurveyRow) {
    if (survey.status !== 'open') return null
    const today = this.today()
    const invites = await this.deps.store.invites(survey.id, ['pending', 'asked'])
    const days = new Map<string, number>()
    let reminded = 0
    for (const invite of invites) {
      if (invite.status !== 'asked' || !invite.askedAt) continue
      const day = reminderDay(localDate(new Date(invite.askedAt), this.timeZone), survey.closesOn)
      if (!day) continue
      if (day <= today) reminded++
      else days.set(day, (days.get(day) ?? 0) + 1)
    }
    return {
      toInvite: invites.filter((invite) => invite.status === 'pending').length,
      reminders: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([on, count]) => ({ on, count })),
      reminded,
      closingDay: addDays(survey.closesOn, 1),
    }
  }

  async create(viewer: Viewer, body: unknown) {
    this.requireManager(viewer)
    const input = await this.checkInput(body)
    const survey = await this.deps.store.createSurvey(randomUUID(), viewer.personId, input)
    return this.detail(viewer, survey.id)
  }

  async update(viewer: Viewer, id: string, body: unknown) {
    this.requireManager(viewer)
    await this.requireSurvey(id)
    const input = await this.checkInput(body)
    if (!(await this.deps.store.updateDraft(id, input)))
      throw new PulseError('invalid_state', 'only a draft changes')
    return this.detail(viewer, id)
  }

  async remove(viewer: Viewer, id: string): Promise<void> {
    this.requireManager(viewer)
    await this.requireSurvey(id)
    if (!(await this.deps.store.deleteDraft(id)))
      throw new PulseError('invalid_state', 'only a draft is deleted')
  }

  async open(viewer: Viewer, id: string) {
    this.requireManager(viewer)
    const survey = await this.requireSurvey(id)
    if (survey.status !== 'draft') throw new PulseError('invalid_state', 'the survey is not a draft')
    if (survey.closesOn < this.today()) throw new PulseError('invalid_state', 'the survey closes in the past')
    const people = await this.audience(survey.teamIds)
    if (people.length < MIN_GROUP_SIZE)
      throw new PulseError('audience_too_small', `the audience has fewer than ${MIN_GROUP_SIZE} people`)
    const invites = people.map((person) => ({ id: randomUUID(), personId: person.id, teamId: person.teamId }))
    if (!(await this.deps.store.open(id, invites)))
      throw new PulseError('invalid_state', 'the survey is not a draft')
    return this.detail(viewer, id)
  }

  async close(viewer: Viewer, id: string) {
    this.requireManager(viewer)
    const survey = await this.requireSurvey(id)
    if (survey.status !== 'open') throw new PulseError('invalid_state', 'the survey is not open')
    await this.finish(survey)
    return this.detail(viewer, id)
  }

  async refreshThemes(viewer: Viewer, id: string) {
    if (!viewer.roles.includes('people_team'))
      throw new PulseError('forbidden', 'only the people team asks for the themes')
    const survey = await this.requireSurvey(id)
    if (survey.status === 'draft') throw new PulseError('invalid_state', 'the survey has not opened')
    this.readSurveyThemes(survey).catch((error: unknown) =>
      console.error(`pulse themes of ${survey.id} failed`, shortError(error)),
    )
    return { status: 'reading' as const }
  }

  private async openAnswers(reader: Reader, surveyId: string) {
    const answers = await this.deps.store.answers(surveyId)
    const values = await this.deps.vault.read(
      reader,
      answers.map((answer) => ({ ...this.answerRef(surveyId, answer.id), sealed: answer.content })),
    )
    return answers.map((answer, index) => {
      const parsed = draftSchema.safeParse(JSON.parse(values[index] ?? '{}'))
      return { ...answer, draft: parsed.success ? parsed.data : emptyDraft() }
    })
  }

  async results(viewer: Viewer, id: string, view: SurveyView = 'all') {
    const survey = await this.requireSurvey(id)
    const scope = await this.scopeOf(viewer, view === 'team')
    if (!scope.all && scope.teams.size === 0) {
      await this.deps.vault.denied(
        { personId: viewer.personId, purpose: 'pulse_results' },
        this.answerRef(survey.id, survey.id),
      )
      throw new PulseError('forbidden', 'the viewer does not follow climate results')
    }
    if (survey.status === 'draft') throw new PulseError('invalid_state', 'the survey has not opened')
    const reader: Reader = { personId: viewer.personId, purpose: 'pulse_results' }
    const [answers, invites, teams, themes] = await Promise.all([
      this.openAnswers(reader, survey.id),
      this.deps.store.inviteCounts(survey.id),
      this.deps.core.listTeams(),
      this.deps.store.themes(survey.id),
    ])
    const teamById = new Map(teams.map((team) => [team.id, team]))
    const perTeam = new Map<string | null, number>()
    for (const answer of answers) perTeam.set(answer.teamId, (perTeam.get(answer.teamId) ?? 0) + 1)
    const shown = shownGroups(teams, perTeam)
    const allowed = (key: string) => scope.all || key === COMPANY_GROUP || scope.teams.has(key)
    const groupsOf = new Map<string | null, string[]>()
    const keysOf = (teamId: string | null) => {
      const cached = groupsOf.get(teamId)
      if (cached) return cached
      const keys = ancestry(teamById, teamId)
      groupsOf.set(teamId, keys)
      return keys
    }
    const invitedIn = (key: string) =>
      invites.filter((row) => keysOf(row.teamId).includes(key)).reduce((sum, row) => sum + row.count, 0)
    const visible = [COMPANY_GROUP, ...teams.map((team) => team.id)].filter(
      (key) => shown.has(key) && allowed(key),
    )
    const themeRows = themes.filter((row) => visible.includes(row.groupKey))
    const themeValues = await this.deps.vault.read(
      reader,
      themeRows.map((row) => ({ ...this.themesRef(survey.id, row.groupKey), sealed: row.content })),
    )
    const themesOf = new Map(
      themeRows.map((row, index) => {
        const parsed = themesSchema.safeParse(JSON.parse(themeValues[index] ?? '{}'))
        return [
          row.groupKey,
          { readAt: row.readAt, answers: row.answers, items: parsed.success ? parsed.data.themes : [] },
        ]
      }),
    )
    const groups = visible.map((key) => {
      const members = answers.filter((answer) => keysOf(answer.teamId).includes(key))
      const team = key === COMPANY_GROUP ? null : teamById.get(key)
      const invited = invitedIn(key)
      return {
        key,
        team: team ? { id: team.id, name: team.name, parentId: team.parentId } : null,
        invited,
        answered: members.length,
        participation: invited > 0 ? Math.round((members.length / invited) * 100) : null,
        questions: survey.questions.map((question) => {
          const values = members.flatMap((answer) => {
            const value = answer.draft.values[question.key]
            return value === undefined ? [] : [value]
          })
          const texts = members.filter((answer) => answer.draft.texts[question.key]?.trim()).length
          return {
            key: question.key,
            kind: question.kind,
            text: question.text,
            topic: question.topic,
            answered: question.kind === 'open' ? texts : values.length,
            stats:
              question.kind !== 'open' && values.length >= MIN_GROUP_SIZE
                ? questionStats(question, values)
                : null,
          }
        }),
        themes: themesOf.get(key) ?? null,
      }
    })
    const invitedPerTeam = new Map<string | null, number>()
    for (const row of invites)
      invitedPerTeam.set(row.teamId, (invitedPerTeam.get(row.teamId) ?? 0) + row.count)
    const reached = shownGroups(teams, invitedPerTeam)
    const answeredIn = (key: string) =>
      invites
        .filter((row) => row.status === 'answered' && keysOf(row.teamId).includes(key))
        .reduce((sum, row) => sum + row.count, 0)
    const participation = [COMPANY_GROUP, ...teams.map((team) => team.id)]
      .filter((key) => reached.has(key) && allowed(key))
      .map((key) => {
        const team = key === COMPANY_GROUP ? null : teamById.get(key)
        return {
          key,
          team: team ? { id: team.id, name: team.name, parentId: team.parentId } : null,
          invited: invitedIn(key),
          answered: answeredIn(key),
        }
      })
    const hiddenGroups = [...perTeam.keys()]
      .flatMap((teamId) => keysOf(teamId).slice(1))
      .filter((key, index, all) => all.indexOf(key) === index && allowed(key) && !shown.has(key)).length
    const identified = scope.all ? await this.identified(answers, teamById, survey.questions) : null
    return {
      survey: await this.summary(survey),
      minGroupSize: MIN_GROUP_SIZE,
      groups,
      participation,
      hiddenGroups,
      identified,
    }
  }

  async openCheckin(createdBy: string, name: string, questions: Question[], closesOn: string) {
    const people = await this.audience(null)
    if (people.length < MIN_GROUP_SIZE) return null
    const id = randomUUID()
    await this.deps.store.createSurvey(id, createdBy, {
      kind: 'pulse',
      name,
      questions,
      teamIds: null,
      opensOn: this.today(),
      closesOn,
    })
    const invites = people.map((person) => ({ id: randomUUID(), personId: person.id, teamId: person.teamId }))
    return (await this.deps.store.open(id, invites)) ? id : null
  }

  async groupMeans(surveyId: string, purpose: string) {
    const survey = await this.requireSurvey(surveyId)
    const [answers, teams] = await Promise.all([
      this.openAnswers(agentReader(purpose), survey.id),
      this.deps.core.listTeams(),
    ])
    const teamById = new Map(teams.map((team) => [team.id, team]))
    const perTeam = new Map<string | null, number>()
    for (const answer of answers) perTeam.set(answer.teamId, (perTeam.get(answer.teamId) ?? 0) + 1)
    const shown = shownGroups(teams, perTeam)
    return [COMPANY_GROUP, ...teams.map((team) => team.id)]
      .filter((key) => shown.has(key))
      .map((key) => {
        const members = answers.filter((answer) => ancestry(teamById, answer.teamId).includes(key))
        const means: Record<string, number> = {}
        for (const question of survey.questions) {
          if (question.kind === 'open') continue
          const values = members.flatMap((answer) => {
            const value = answer.draft.values[question.key]
            return value === undefined ? [] : [value]
          })
          if (values.length >= MIN_GROUP_SIZE)
            means[question.key] = values.reduce((sum, value) => sum + value, 0) / values.length
        }
        return {
          key,
          teamName: key === COMPANY_GROUP ? null : (teamById.get(key)?.name ?? null),
          answered: members.length,
          means,
        }
      })
      .filter((group) => group.answered >= MIN_GROUP_SIZE)
  }

  async groupThemes(surveyId: string, purpose: string) {
    const rows = await this.deps.store.themes(surveyId)
    const values = await this.deps.vault.read(
      agentReader(purpose),
      rows.map((row) => ({ ...this.themesRef(surveyId, row.groupKey), sealed: row.content })),
    )
    return rows.map((row, index) => {
      const parsed = themesSchema.safeParse(JSON.parse(values[index] ?? '{}'))
      return {
        key: row.groupKey,
        answers: row.answers,
        themes: parsed.success
          ? parsed.data.themes.map((theme) => ({
              title: theme.title,
              tone: theme.tone,
              answers: theme.answers,
            }))
          : [],
      }
    })
  }

  private async identified(
    answers: readonly { identifiedPersonId: string | null; teamId: string | null; draft: Draft }[],
    teams: ReadonlyMap<string, Team>,
    questions: readonly Question[],
  ) {
    const named = answers.filter((answer) => answer.identifiedPersonId !== null)
    if (named.length === 0) return []
    const people = new Map((await this.deps.core.listPeople()).map((person) => [person.id, person]))
    return named.map((answer) => {
      const person = people.get(answer.identifiedPersonId as string)
      return {
        person: person ? { id: person.id, name: person.name } : null,
        team: answer.teamId ? (teams.get(answer.teamId)?.name ?? null) : null,
        answers: questions.map((question) => ({
          key: question.key,
          value: answer.draft.values[question.key] ?? null,
          text: answer.draft.texts[question.key] ?? null,
        })),
      }
    })
  }

  async readSurveyThemes(survey: SurveyRow): Promise<number> {
    const answers = await this.openAnswers(agentReader('pulse_themes'), survey.id)
    const teams = await this.deps.core.listTeams()
    const teamById = new Map(teams.map((team) => [team.id, team]))
    const perTeam = new Map<string | null, number>()
    for (const answer of answers) perTeam.set(answer.teamId, (perTeam.get(answer.teamId) ?? 0) + 1)
    const shown = shownGroups(teams, perTeam)
    const saved: { groupKey: string; answers: number; content: string }[] = []
    for (const key of [COMPANY_GROUP, ...teams.map((team) => team.id)]) {
      if (!shown.has(key)) continue
      const members = answers
        .filter((answer) => ancestry(teamById, answer.teamId).includes(key))
        .map((answer) => answer.draft)
        .filter((draft) => Object.values(draft.texts).some((text) => text.trim()))
      if (members.length < MIN_GROUP_SIZE) continue
      const themes: Themes = await readThemes(this.deps.gateway, this.deps.actions, {
        surveyId: survey.id,
        groupKey: key,
        surveyName: survey.name,
        questions: survey.questions,
        answers: members,
      })
      saved.push({
        groupKey: key,
        answers: members.length,
        content: await this.deps.vault.seal(this.themesRef(survey.id, key), JSON.stringify(themes)),
      })
    }
    await this.deps.store.saveThemes(survey.id, saved)
    return saved.length
  }

  async tick(): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    try {
      const today = this.today()
      for (const survey of await this.deps.store.surveys({ status: 'open' })) {
        try {
          if (survey.closesOn < today) await this.finish(survey)
          else if (survey.opensOn <= today) await this.sendInvites(survey.id)
        } catch (error) {
          console.error(`pulse survey ${survey.id} failed`, shortError(error))
        }
      }
    } finally {
      this.ticking = false
    }
  }

  startTicker(intervalMs = 5 * 60 * 1000): void {
    if (this.ticker) return
    this.ticker = setInterval(() => {
      this.tick().catch((error: unknown) => console.error('pulse tick failed', shortError(error)))
    }, intervalMs)
    this.ticker.unref()
  }

  stopTicker(): void {
    if (this.ticker) clearInterval(this.ticker)
    this.ticker = null
  }

  async sendInvites(surveyId: string): Promise<number> {
    const { slack, core, store } = this.deps
    if (!slack) return 0
    const survey = await store.survey(surveyId)
    if (survey?.status !== 'open') return 0
    const pending = (await store.invites(surveyId, ['pending'])).slice(0, INVITES_PER_TICK)
    let sent = 0
    for (const invite of pending) {
      const person = await core.getPerson(invite.personId)
      if (!person || person.status === 'offboarded') {
        await store.moveInvite(invite.id, ['pending'], { status: 'closed' })
        continue
      }
      try {
        const userId = await slack.direct.userByEmail(person.workEmail.toLowerCase())
        if (!userId) {
          await store.moveInvite(invite.id, ['pending'], { status: 'unreachable' })
          continue
        }
        if (!(await store.moveInvite(invite.id, ['pending'], { status: 'asked', askedAt: this.now() })))
          continue
        const intro = pulseText.intro(firstName(person), survey.kind, survey.name, survey.closesOn)
        const posted = await slack.direct.direct(userId, openingMessage(intro))
        await slack.threads.link({
          subjectRef: `${PULSE_PREFIX}${invite.id}`,
          channel: posted.channel,
          threadTs: posted.ts,
          slackUser: userId,
          personId: person.id,
          notifiedStatus: 'asked',
        })
        sent++
      } catch (error) {
        await store.moveInvite(invite.id, ['asked'], { status: 'pending' })
        console.error(`pulse invite ${invite.id} not sent`, shortError(error))
        break
      }
    }
    return sent
  }

  private async openDraft(invite: InviteRow, purpose: string): Promise<Draft> {
    if (!invite.draft) return emptyDraft()
    const value = await this.deps.vault.readOne(agentReader(purpose), {
      ...this.draftRef(invite),
      sealed: invite.draft,
    })
    const parsed = draftSchema.safeParse(JSON.parse(value ?? '{}'))
    return parsed.success ? parsed.data : emptyDraft()
  }

  private async submit(invite: InviteRow, draft: Draft, identifiedPersonId: string | null): Promise<boolean> {
    const answerId = randomUUID()
    return this.deps.store.submit(invite, ['answering', 'confirming'], {
      id: answerId,
      identifiedPersonId,
      content: await this.deps.vault.seal(
        this.answerRef(invite.surveyId, answerId),
        JSON.stringify(answerOf(draft)),
      ),
    })
  }

  async finish(survey: SurveyRow): Promise<void> {
    if (!(await this.deps.store.markClosed(survey.id))) return
    for (const invite of await this.deps.store.invites(survey.id, ['answering', 'confirming'])) {
      try {
        const draft = await this.openDraft(invite, 'pulse_close')
        if (hasAnything(draft)) await this.submit(invite, draft, null)
      } catch (error) {
        console.error(`pulse invite ${invite.id} not submitted at close`, shortError(error))
      }
    }
    await this.deps.store.closeInvites(survey.id)
    try {
      await this.readSurveyThemes(survey)
    } catch (error) {
      if (!(error instanceof ModelGatewayError && error.code === 'not_configured'))
        console.error(`pulse themes of ${survey.id} failed`, shortError(error))
    }
    await this.report(survey)
  }

  private async report(survey: SurveyRow): Promise<void> {
    const { slack, core } = this.deps
    if (!slack) return
    try {
      const creator = await core.getPerson(survey.createdBy)
      if (!creator || creator.status === 'offboarded') return
      const userId = await slack.direct.userByEmail(creator.workEmail.toLowerCase())
      if (!userId) return
      const { counts } = await this.summary(survey)
      await slack.direct.direct(userId, {
        text: pulseText.report(survey.name, counts.answered, counts.invited, this.surveyUrl(survey.id)),
      })
    } catch (error) {
      console.error(`pulse report of ${survey.id} not sent`, shortError(error))
    }
  }

  private async conversation(viewer: Viewer, inviteId: string) {
    const invite = await this.deps.store.invite(inviteId)
    if (!invite || invite.personId !== viewer.personId)
      return { done: { status: 'asked', messages: [{ text: pulseText.notYours }] } satisfies HandlerResult }
    const survey = await this.deps.store.survey(invite.surveyId)
    if (survey?.status !== 'open')
      return {
        done: { status: 'closed', messages: [{ text: pulseText.surveyClosed }] } satisfies HandlerResult,
      }
    if (invite.status === 'answered')
      return {
        done: { status: 'answered', messages: [{ text: pulseText.alreadySent }] } satisfies HandlerResult,
      }
    if (!talking.includes(invite.status))
      return {
        done: { status: 'closed', messages: [{ text: pulseText.surveyClosed }] } satisfies HandlerResult,
      }
    return { invite, survey }
  }

  private async brief(personId: string): Promise<string | null> {
    if (!this.deps.personBrief) return null
    try {
      return await this.deps.personBrief(personId)
    } catch (error) {
      console.error('person brief not read', shortError(error))
      return null
    }
  }

  private async readConversation(
    invite: InviteRow,
    survey: SurveyRow,
    draft: Draft,
    text: string,
    correcting: boolean,
  ): Promise<TurnReading> {
    try {
      return await readTurn(this.deps.gateway, this.deps.actions, {
        inviteId: invite.id,
        survey: { name: survey.name, kind: survey.kind, closesOn: survey.closesOn },
        questions: survey.questions,
        draft,
        asked: draft.asked ?? pulseText.opener,
        reply: text,
        person: await this.brief(invite.personId),
        correcting,
      })
    } catch (error) {
      if (!(error instanceof ModelGatewayError && error.code === 'not_configured')) throw error
      const pending = pendingQuestions(survey.questions, draft)
      const listed = correcting || (draft.asked !== undefined && draft.asked !== pulseText.opener)
      if (!listed) return { draft, next: questionsMessage(pending, 0).text, stop: false }
      const read = parseWithoutAgent(correcting ? survey.questions : pending, draft, text)
      const left = pendingQuestions(survey.questions, read.draft)
      return {
        draft: read.draft,
        next: correcting || left.length === 0 ? null : questionsMessage(left, 0).text,
        stop: false,
      }
    }
  }

  private async sealDraft(invite: InviteRow, draft: Draft): Promise<string> {
    return this.deps.vault.seal(this.draftRef(invite), JSON.stringify(draft))
  }

  async reply(viewer: Viewer, inviteId: string, text: string): Promise<HandlerResult> {
    const found = await this.conversation(viewer, inviteId)
    if ('done' in found) return found.done
    const { invite, survey } = found
    const ref = `${PULSE_PREFIX}${invite.id}`
    const draft = await this.openDraft(invite, 'pulse_reply')
    if (invite.status === 'confirming') {
      if (invite.followUps >= MAX_CORRECTIONS)
        return {
          status: 'confirming',
          messages: [{ text: pulseText.stillConfirming }, confirmMessage(ref, survey.questions, draft)],
        }
      const reading = await this.readConversation(invite, survey, draft, text, true)
      await this.deps.store.moveInvite(invite.id, ['confirming'], {
        status: 'confirming',
        draft: await this.sealDraft(invite, reading.draft),
        followUps: invite.followUps + 1,
      })
      return { status: 'confirming', messages: [confirmMessage(ref, survey.questions, reading.draft)] }
    }
    const reading = await this.readConversation(invite, survey, draft, text, false)
    const turn = invite.batch + 1
    const left = pendingQuestions(survey.questions, reading.draft)
    const ended = reading.stop || left.length === 0 || turn >= MAX_CONVERSATION_TURNS
    if (ended && !hasAnything(reading.draft)) {
      await this.deps.store.moveInvite(invite.id, talking, {
        status: 'answering',
        draft: await this.sealDraft(invite, { ...reading.draft, asked: pulseText.opener }),
        batch: turn,
      })
      return { status: 'answering', messages: [{ text: pulseText.paused(survey.closesOn) }] }
    }
    if (!ended) {
      const next = reading.next ?? askAbout(left[0] as Question)
      await this.deps.store.moveInvite(invite.id, talking, {
        status: 'answering',
        draft: await this.sealDraft(invite, { ...reading.draft, asked: next }),
        batch: turn,
        followUps: 0,
      })
      return { status: 'answering', messages: [{ text: next }] }
    }
    const settled: Draft = { ...reading.draft }
    delete settled.asked
    await this.deps.store.moveInvite(invite.id, talking, {
      status: 'confirming',
      draft: await this.sealDraft(invite, settled),
      batch: turn,
      followUps: 0,
    })
    return { status: 'confirming', messages: [confirmMessage(ref, survey.questions, settled)] }
  }

  async choose(viewer: Viewer, inviteId: string, choice: string): Promise<HandlerResult> {
    const found = await this.conversation(viewer, inviteId)
    if ('done' in found) return found.done
    const { invite, survey } = found
    if (invite.status !== 'confirming' || (choice !== 'anonymous' && choice !== 'identified'))
      return { status: invite.status, messages: [] }
    const draft = await this.openDraft(invite, 'pulse_submit')
    if (!(await this.submit(invite, draft, choice === 'identified' ? viewer.personId : null)))
      return { status: 'answered', messages: [{ text: pulseText.alreadySent }] }
    return {
      status: 'answered',
      replace: { text: [pulseText.confirm, ...summaryLines(survey.questions, draft)].join('\n') },
      messages: [{ text: choice === 'identified' ? pulseText.sentIdentified : pulseText.sentAnonymous }],
    }
  }

  async awaitingReply(inviteId: string): Promise<boolean> {
    const invite = await this.deps.store.invite(inviteId)
    if (!invite || !talking.includes(invite.status)) return false
    return (await this.deps.store.survey(invite.surveyId))?.status === 'open'
  }

  async threadUpdate(inviteId: string, notified: string | null): Promise<HandlerResult | null> {
    const invite = await this.deps.store.invite(inviteId)
    const survey = invite ? await this.deps.store.survey(invite.surveyId) : undefined
    if (!invite || !survey) return { status: 'closed', messages: [] }
    if (survey.status !== 'open') {
      const sentAtClose =
        invite.status === 'answered' && (notified === 'answering' || notified === 'confirming')
      return { status: 'closed', messages: sentAtClose ? [{ text: pulseText.closedSent }] : [] }
    }
    if (invite.status !== 'asked' || notified !== 'asked' || !invite.askedAt) return null
    const remindOn = reminderDay(localDate(new Date(invite.askedAt), this.timeZone), survey.closesOn)
    if (!remindOn || remindOn > this.today()) return null
    return { status: 'reminded', messages: [{ text: pulseText.reminder(survey.closesOn) }] }
  }
}
