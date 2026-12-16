import {
  batchesOf,
  MAX_PULSE_QUESTIONS,
  type Question,
  type SurveyInput,
  type SurveyKind,
} from '../../../../src/pulse/model.js'
import type { SurveyDetail, SurveyProposal, TeamOption } from './climate-api.js'

export const wizardSteps = ['goal', 'questions', 'audience', 'review'] as const
export type WizardStep = (typeof wizardSteps)[number]

export type QuestionGroup = { topic: string | null; reason: string | null; questions: Question[] }

export type WizardState = {
  objective: string
  kind: SurveyKind
  kindReason: string | null
  name: string
  groups: QuestionGroup[]
  everyone: boolean
  teamIds: string[]
  audienceReason: string | null
  opensOn: string
  closesOn: string
}

export const MAX_SURVEY_QUESTIONS = 40

export function groupsOfProposal(proposal: SurveyProposal): QuestionGroup[] {
  const closing =
    proposal.closing.length > 0 ? [{ topic: null, reason: null, questions: proposal.closing }] : []
  return [...proposal.themes.filter((theme) => theme.questions.length > 0), ...closing]
}

export function stateOfProposal(objective: string, proposal: SurveyProposal): WizardState {
  return {
    objective,
    kind: proposal.kind,
    kindReason: proposal.kindReason,
    name: proposal.name,
    groups: groupsOfProposal(proposal),
    everyone: proposal.teamIds === null,
    teamIds: proposal.teamIds ?? [],
    audienceReason: proposal.audienceReason,
    opensOn: proposal.opensOn,
    closesOn: proposal.closesOn,
  }
}

export function groupsOfQuestions(questions: readonly Question[]): QuestionGroup[] {
  const groups: QuestionGroup[] = []
  const closing: Question[] = []
  for (const question of questions) {
    if (question.kind === 'open' || !question.topic) {
      closing.push(question)
      continue
    }
    const group = groups.find((candidate) => candidate.topic === question.topic)
    if (group) group.questions.push(question)
    else groups.push({ topic: question.topic, reason: null, questions: [question] })
  }
  return closing.length > 0 ? [...groups, { topic: null, reason: null, questions: closing }] : groups
}

export function stateOfSurvey(survey: SurveyDetail): WizardState {
  return {
    objective: '',
    kind: survey.kind,
    kindReason: null,
    name: survey.name,
    groups: groupsOfQuestions(survey.questions),
    everyone: survey.teamIds === null,
    teamIds: survey.teamIds ?? [],
    audienceReason: null,
    opensOn: survey.opensOn,
    closesOn: survey.closesOn,
  }
}

export const questionsOf = (groups: readonly QuestionGroup[]): Question[] => [
  ...groups.filter((group) => group.topic !== null).flatMap((group) => group.questions),
  ...groups.filter((group) => group.topic === null).flatMap((group) => group.questions),
]

export const themeCount = (groups: readonly QuestionGroup[]) =>
  groups.filter((group) => group.topic !== null && group.questions.length > 0).length

export const minutesToAnswer = (count: number) => Math.max(1, Math.ceil(count / 2))

export const questionLimit = (kind: SurveyKind) =>
  kind === 'pulse' ? MAX_PULSE_QUESTIONS : MAX_SURVEY_QUESTIONS

export const roomFor = (state: Pick<WizardState, 'kind' | 'groups'>) =>
  questionLimit(state.kind) - questionsOf(state.groups).length

export function removeQuestion(groups: readonly QuestionGroup[], key: string): QuestionGroup[] {
  return groups
    .map((group) => ({ ...group, questions: group.questions.filter((question) => question.key !== key) }))
    .filter((group) => group.questions.length > 0)
}

export function replaceQuestion(
  groups: readonly QuestionGroup[],
  key: string,
  next: Question,
): QuestionGroup[] {
  return groups.map((group) => ({
    ...group,
    questions: group.questions.map((question) =>
      question.key === key ? { ...next, key, topic: group.topic ?? next.topic } : question,
    ),
  }))
}

const sameTopic = (a: string | null, b: string | null) =>
  a !== null && b !== null && a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }) === 0

export function addQuestion(groups: readonly QuestionGroup[], question: Question): QuestionGroup[] {
  if (question.kind === 'open' || !question.topic) {
    const closing = groups.find((group) => group.topic === null)
    if (closing)
      return groups.map((group) =>
        group === closing ? { ...group, questions: [...group.questions, question] } : group,
      )
    return [...groups, { topic: null, reason: null, questions: [question] }]
  }
  const match = groups.find((group) => sameTopic(group.topic, question.topic))
  if (match)
    return groups.map((group) =>
      group === match
        ? { ...group, questions: [...group.questions, { ...question, topic: group.topic }] }
        : group,
    )
  const themes = groups.filter((group) => group.topic !== null)
  const closing = groups.filter((group) => group.topic === null)
  return [...themes, { topic: question.topic, reason: null, questions: [question] }, ...closing]
}

export function topicOfRequest(text: string): string {
  const clean = text.trim().replace(/\s+/g, ' ').slice(0, 60)
  return clean.charAt(0).toLocaleUpperCase('pt-BR') + clean.slice(1)
}

export function surveyInputOf(state: WizardState): SurveyInput {
  return {
    kind: state.kind,
    name: state.name.trim(),
    questions: questionsOf(state.groups),
    teamIds: state.everyone || state.teamIds.length === 0 ? null : state.teamIds,
    opensOn: state.opensOn,
    closesOn: state.closesOn,
  }
}

export type WizardProblem = 'name' | 'questions' | 'tooMany' | 'teams' | 'dates' | 'audience'

export function wizardProblem(
  state: WizardState,
  audience: number,
  minGroupSize: number,
): WizardProblem | null {
  if (state.name.trim().length < 3) return 'name'
  const count = questionsOf(state.groups).length
  if (count === 0) return 'questions'
  if (count > questionLimit(state.kind)) return 'tooMany'
  if (!state.everyone && state.teamIds.length === 0) return 'teams'
  if (state.closesOn < state.opensOn) return 'dates'
  if (audience < minGroupSize) return 'audience'
  return null
}

export function audienceSize(
  state: Pick<WizardState, 'everyone' | 'teamIds'>,
  teams: readonly TeamOption[],
  headcount: number,
) {
  if (state.everyone) return headcount
  const chosen = new Set(state.teamIds)
  return teams.filter((team) => chosen.has(team.id)).reduce((sum, team) => sum + team.headcount, 0)
}

export type ResultSplit = { id: string; name: string; headcount: number; small: boolean }

export function resultSplit(
  state: Pick<WizardState, 'everyone' | 'teamIds'>,
  teams: readonly TeamOption[],
  minGroupSize: number,
): ResultSplit[] {
  const chosen = new Set(state.teamIds)
  return teams
    .filter((team) => (state.everyone ? team.depth === 0 : chosen.has(team.id)))
    .filter((team) => team.headcount > 0)
    .map((team) => ({
      id: team.id,
      name: team.name,
      headcount: team.headcount,
      small: team.headcount < minGroupSize,
    }))
}

export const messageCount = (questions: readonly Question[]) => batchesOf(questions).length

export const firstMessage = (questions: readonly Question[]) => batchesOf(questions)[0] ?? []

export function stepDone(step: WizardStep, current: WizardStep) {
  return wizardSteps.indexOf(step) < wizardSteps.indexOf(current)
}

const monthOf = (date: string) =>
  new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`))

const dayOf = (date: string) => Number(date.slice(8, 10))

export const dayMonth = (date: string) => `${dayOf(date)} de ${monthOf(date)}`

export function dateSpan(from: string, to: string) {
  if (from.slice(0, 7) === to.slice(0, 7)) return `${dayOf(from)} a ${dayMonth(to)}`
  return `${dayMonth(from)} a ${dayMonth(to)}`
}
