import { shownGroups } from '../../../../src/core/groups.js'
import { buildOrgChart } from '../../../../src/org/chart.js'
import { exampleOrg, examplePeopleIds, exampleTeamIds } from '../../../../src/org/fixtures.js'
import {
  type Draft,
  type Question,
  questionStats,
  type SurveyKind,
  starterQuestions,
} from '../../../../src/pulse/model.js'
import { ApiError } from '../../api/fetch-json.js'
import type { Session } from '../../session/session.js'
import {
  type IdentifiedAnswer,
  managesClimate,
  type ProposalInput,
  type QuestionInput,
  type ResultGroup,
  readsIdentified,
  type SurveyDetail,
  type SurveyModel,
  type SurveyPlan,
  type SurveyProposal,
  type SurveyResults,
  type SurveySummary,
  type Theme,
} from './climate-api.js'

const MIN = 5
const teamId = (key: string) => exampleTeamIds[key] ?? key
const companyRoot = teamId('company')
const areas = exampleOrg.teams
  .filter((team) => team.id !== companyRoot)
  .map((team) => ({ ...team, parentId: team.parentId === companyRoot ? null : team.parentId }))

const pulseQuestions: Question[] = [
  {
    key: 'wellbeing',
    kind: 'scale',
    topic: 'Bem-estar',
    text: 'Estou bem no trabalho nestas últimas semanas.',
  },
  {
    key: 'workload',
    kind: 'scale',
    topic: 'Carga de trabalho',
    text: 'Minha carga de trabalho está sustentável.',
  },
  {
    key: 'year_end',
    kind: 'scale',
    topic: 'Planejamento',
    text: 'Sei o que é prioridade para o meu time em janeiro.',
  },
  { key: 'help', kind: 'open', topic: null, text: 'O que mais ajudaria você agora?' },
]

type Example = {
  summary: Omit<SurveySummary, 'closedAt'>
  questions: Question[]
  createdAt: string
  openedAt: string | null
  closedAt: string | null
  plan: SurveyPlan | null
}

const counts = (invited: number, answered: number, answering: number, unreachable: number) => ({
  invited,
  unreachable,
  waiting: invited - answered - answering - unreachable,
  answering,
  answered,
})

const examples: Example[] = [
  {
    summary: {
      id: '3f6b1d2e-8a4c-4e5f-9b7a-2c1d0e9f8a01',
      kind: 'survey',
      name: 'Clima do 2º semestre',
      status: 'open',
      opensOn: '2026-12-07',
      closesOn: '2026-12-18',
      teamIds: null,
      questionCount: starterQuestions.survey.length,
      themesAt: null,
      counts: counts(52, 34, 4, 1),
    },
    questions: starterQuestions.survey,
    createdAt: '2026-11-28T13:00:00.000Z',
    openedAt: '2026-12-05T12:00:00.000Z',
    closedAt: null,
    plan: {
      toInvite: 0,
      reminders: [{ on: '2026-12-17', count: 4 }],
      reminded: 9,
      closingDay: '2026-12-19',
    },
  },
  {
    summary: {
      id: '5d7f9b1c-3e5a-4c7e-9f1b-8a0c2e4f6b05',
      kind: 'pulse',
      name: 'Pulso de fim de ano',
      status: 'open',
      opensOn: '2026-12-16',
      closesOn: '2026-12-21',
      teamIds: [teamId('technology')],
      questionCount: pulseQuestions.length,
      themesAt: null,
      counts: counts(7, 1, 1, 0),
    },
    questions: pulseQuestions,
    createdAt: '2026-12-15T18:10:00.000Z',
    openedAt: '2026-12-16T12:00:00.000Z',
    closedAt: null,
    plan: {
      toInvite: 0,
      reminders: [{ on: '2026-12-19', count: 5 }],
      reminded: 0,
      closingDay: '2026-12-22',
    },
  },
  {
    summary: {
      id: '7a2c4e6f-1b3d-4f5a-8c9e-0d2f4a6b8c02',
      kind: 'pulse',
      name: 'Pulso de janeiro',
      status: 'draft',
      opensOn: '2027-01-18',
      closesOn: '2027-01-22',
      teamIds: [teamId('sales'), teamId('operations')],
      questionCount: pulseQuestions.length,
      themesAt: null,
      counts: counts(0, 0, 0, 0),
    },
    questions: pulseQuestions,
    createdAt: '2026-12-15T17:20:00.000Z',
    openedAt: null,
    closedAt: null,
    plan: null,
  },
  {
    summary: {
      id: '9c4e6a8b-2d5f-4a1c-8e3b-5f7a9c1e3d03',
      kind: 'pulse',
      name: 'Pulso de setembro',
      status: 'closed',
      opensOn: '2026-09-14',
      closesOn: '2026-09-18',
      teamIds: null,
      questionCount: starterQuestions.pulse.length,
      themesAt: '2026-09-19T09:00:00.000Z',
      counts: counts(49, 37, 0, 2),
    },
    questions: starterQuestions.pulse,
    createdAt: '2026-09-08T13:00:00.000Z',
    openedAt: '2026-09-11T12:00:00.000Z',
    closedAt: '2026-09-19T03:00:00.000Z',
    plan: null,
  },
  {
    summary: {
      id: '1e3a5c7d-4f6b-4c8a-9d2e-7b9d1f3a5c04',
      kind: 'survey',
      name: 'Clima do 1º semestre',
      status: 'closed',
      opensOn: '2026-06-01',
      closesOn: '2026-06-12',
      teamIds: null,
      questionCount: starterQuestions.survey.length,
      themesAt: '2026-06-13T09:00:00.000Z',
      counts: counts(58, 42, 0, 1),
    },
    questions: starterQuestions.survey,
    createdAt: '2026-05-20T13:00:00.000Z',
    openedAt: '2026-05-29T12:00:00.000Z',
    closedAt: '2026-06-13T03:00:00.000Z',
    plan: null,
  },
]

const missing = (path: string) => new ApiError(404, path)

const byId = (id: string) => {
  const found = examples.find((example) => example.summary.id === id)
  if (!found) throw missing(`/api/pulse/surveys/${id}`)
  return found
}

function ledTeams(session: Session): Set<string> {
  const lines = new Map(exampleOrg.people.map((person) => [person.id, person.leaderId]))
  const leads = (leadId: string | null) => {
    let current = leadId
    const seen = new Set<string>()
    while (current && !seen.has(current)) {
      if (current === session.person.id) return true
      seen.add(current)
      current = lines.get(current) ?? null
    }
    return false
  }
  const found = new Set(exampleOrg.teams.filter((team) => leads(team.leadId)).map((team) => team.id))
  let grew = true
  while (grew) {
    grew = false
    for (const team of exampleOrg.teams) {
      if (team.parentId && found.has(team.parentId) && !found.has(team.id)) {
        found.add(team.id)
        grew = true
      }
    }
  }
  return found
}

const summaryOf = (example: Example): SurveySummary => ({ ...example.summary, closedAt: example.closedAt })

export function exampleSurveys(session: Session): SurveySummary[] {
  if (managesClimate(session)) return examples.map(summaryOf)
  if (ledTeams(session).size === 0) return []
  return examples.filter((example) => example.summary.status !== 'draft').map(summaryOf)
}

export function exampleModel(kind: SurveyKind): SurveyModel {
  return { kind, questions: starterQuestions[kind], minGroupSize: MIN }
}

export function exampleSurvey(id: string, session: Session): SurveyDetail {
  const example = byId(id)
  const manager = managesClimate(session)
  if (!manager && (example.summary.status === 'draft' || ledTeams(session).size === 0))
    throw new ApiError(403, `/api/pulse/surveys/${id}`)
  const marta = exampleOrg.people.find((person) => person.id === examplePeopleIds.marta)
  return {
    ...summaryOf(example),
    questions: example.questions,
    plan: example.plan,
    createdBy: marta ? { id: marta.id, name: marta.name } : null,
    createdAt: example.createdAt,
    openedAt: example.openedAt,
    canEdit: manager && example.summary.status === 'draft',
    canOpen: manager && example.summary.status === 'draft',
    canClose: manager && example.summary.status === 'open',
  }
}

export function exampleChart() {
  return buildOrgChart({ ...exampleOrg, today: '2026-12-16' })
}

const answeredPerTeam: Record<string, number> = {
  'new-business': 8,
  renewals: 6,
  engineering: 7,
  design: 2,
  data: 3,
  support: 4,
  logistics: 3,
  education: 6,
  people: 3,
}

const invitedPerTeam: Record<string, number> = {
  'new-business': 11,
  renewals: 9,
  engineering: 9,
  design: 3,
  data: 4,
  support: 6,
  logistics: 4,
  education: 8,
  people: 4,
}

const moodOf: Record<string, number> = {
  'new-business': 0.15,
  renewals: -0.55,
  engineering: 0.6,
  design: 0.4,
  data: 0.3,
  support: -0.2,
  logistics: -0.4,
  education: 0.75,
  people: 0.5,
}

function seeded(seed: number) {
  let state = seed
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296
    return state / 4294967296
  }
}

function valueFor(question: Question, mood: number, random: () => number): number {
  const lean = mood + (random() - 0.5) * 1.6
  if (question.kind === 'nps') return Math.max(0, Math.min(10, Math.round(7.6 + lean * 2.4)))
  return Math.max(1, Math.min(5, Math.round(3.6 + lean * 1.2)))
}

function distribute(total: number, weights: Record<string, number>): Record<string, number> {
  const sum = Object.values(weights).reduce((all, weight) => all + weight, 0)
  const exact = Object.entries(weights).map(([key, weight]) => ({ key, share: (total * weight) / sum }))
  const shares = Object.fromEntries(exact.map(({ key, share }) => [key, Math.floor(share)]))
  let left = total - Object.values(shares).reduce((all, share) => all + share, 0)
  for (const { key } of [...exact].sort((a, b) => (b.share % 1) - (a.share % 1))) {
    if (left <= 0) break
    shares[key] = (shares[key] ?? 0) + 1
    left -= 1
  }
  return shares
}

function inAudience(survey: Example, weights: Record<string, number>): Record<string, number> {
  const audience = survey.summary.teamIds
  if (!audience) return weights
  return Object.fromEntries(
    Object.entries(weights).filter(([key]) =>
      ancestry(teamId(key)).some((group) => audience.includes(group)),
    ),
  )
}

function answersFor(survey: Example): { teamId: string; draft: Draft }[] {
  const random = seeded(survey.summary.id.charCodeAt(0) * 97 + survey.summary.questionCount)
  const perTeam = distribute(survey.summary.counts.answered, inAudience(survey, answeredPerTeam))
  return Object.entries(perTeam).flatMap(([key, total]) => {
    return Array.from({ length: total }, (_, index) => {
      const values: Record<string, number> = {}
      const texts: Record<string, string> = {}
      for (const question of survey.questions) {
        if (question.kind === 'open') {
          if (random() > 0.2) texts[question.key] = 'resposta escrita inventada'
          continue
        }
        if (key === 'renewals' && question.key === 'growth' && index < 2) continue
        values[question.key] = valueFor(question, moodOf[key] ?? 0, random)
      }
      return { teamId: teamId(key), draft: { values, texts } }
    })
  })
}

const themesByGroup: Record<string, Theme[]> = {
  company: [
    {
      title: 'Autonomia no dia a dia',
      summary:
        'Muitas pessoas dizem que decidem como fazer o próprio trabalho e querem manter essa liberdade.',
      tone: 'positive',
      answers: 14,
    },
    {
      title: 'Prioridades que mudam no meio do mês',
      summary: 'Parte das respostas pede menos troca de prioridade depois que o mês começa.',
      tone: 'negative',
      answers: 9,
    },
    {
      title: 'Reuniões longas',
      summary: 'Algumas pessoas querem reuniões mais curtas e com pauta enviada antes.',
      tone: 'mixed',
      answers: 6,
    },
  ],
  sales: [
    {
      title: 'Metas claras',
      summary: 'O time diz que entende a meta do mês e como ela é medida.',
      tone: 'positive',
      answers: 5,
    },
    {
      title: 'Ferramentas lentas',
      summary: 'As respostas citam ferramentas que demoram para registrar as ligações.',
      tone: 'negative',
      answers: 4,
    },
  ],
  technology: [
    {
      title: 'Tempo para melhorar o que existe',
      summary: 'O time pede espaço fixo no ciclo para cuidar do que já está no ar.',
      tone: 'mixed',
      answers: 5,
    },
  ],
}

function ancestry(teamIdValue: string | null): string[] {
  const keys = ['company']
  const teams = new Map(exampleOrg.teams.map((team) => [team.id, team]))
  let current = teamIdValue ? teams.get(teamIdValue) : undefined
  while (current && current.id !== companyRoot) {
    keys.push(current.id)
    current = current.parentId ? teams.get(current.parentId) : undefined
  }
  return keys
}

function identifiedFor(survey: Example): IdentifiedAnswer[] {
  const named = [
    { key: 'clara', team: 'renewals' },
    { key: 'vitor', team: 'design' },
  ]
  return named.map(({ key, team }, index) => {
    const person = exampleOrg.people.find((row) => row.id === examplePeopleIds[key])
    const teamName = exampleOrg.teams.find((row) => row.id === teamId(team))?.name ?? null
    return {
      person: person ? { id: person.id, name: person.name } : null,
      team: teamName,
      answers: survey.questions.map((question, position) => ({
        key: question.key,
        value:
          question.kind === 'open'
            ? null
            : question.kind === 'nps'
              ? 8 - index
              : ((position + index) % 3) + 3,
        text:
          question.kind === 'open'
            ? index === 0
              ? 'Gostaria de uma conversa sobre a meta do próximo trimestre.'
              : 'Mais tempo de foco sem reunião às sextas.'
            : null,
      })),
    }
  })
}

export function exampleResults(id: string, session: Session): SurveyResults {
  const survey = byId(id)
  const path = `/api/pulse/surveys/${id}/results`
  const peopleTeam = session.roles.includes('people_team')
  const led = ledTeams(session)
  if (!peopleTeam && led.size === 0) throw new ApiError(403, path)
  if (survey.summary.status === 'draft') throw new ApiError(409, path)
  const answers = answersFor(survey)
  const allowed = (key: string) => peopleTeam || key === 'company' || led.has(key)
  const keys = ['company', ...areas.map((team) => team.id)]
  const membersOf = (key: string) => answers.filter((answer) => ancestry(answer.teamId).includes(key))
  const invitedPer = distribute(survey.summary.counts.invited, inAudience(survey, invitedPerTeam))
  const invitedOf = (key: string) =>
    Object.entries(invitedPer)
      .filter(([team]) => ancestry(teamId(team)).includes(key))
      .reduce((sum, [, count]) => sum + count, 0)
  const perTeam = new Map<string | null, number>()
  for (const answer of answers) perTeam.set(answer.teamId, (perTeam.get(answer.teamId) ?? 0) + 1)
  const shownKeys = shownGroups(areas, perTeam)
  const shown = keys.filter((key) => shownKeys.has(key))
  const groups: ResultGroup[] = shown.filter(allowed).map((key) => {
    const members = membersOf(key)
    const team = areas.find((row) => row.id === key)
    const invited = Math.max(invitedOf(key), members.length)
    const themeKey = Object.entries(exampleTeamIds).find(([, value]) => value === key)?.[0] ?? key
    const items = themesByGroup[themeKey]
    return {
      key,
      team: team ? { id: team.id, name: team.name, parentId: team.parentId } : null,
      invited,
      answered: members.length,
      participation: Math.round((members.length / invited) * 100),
      questions: survey.questions.map((question) => {
        const values = members.flatMap((answer) => {
          const value = answer.draft.values[question.key]
          return value === undefined ? [] : [value]
        })
        const texts = members.filter((answer) => answer.draft.texts[question.key]).length
        return {
          key: question.key,
          kind: question.kind,
          text: question.text,
          topic: question.topic,
          answered: question.kind === 'open' ? texts : values.length,
          stats: question.kind !== 'open' && values.length >= MIN ? questionStats(question, values) : null,
        }
      }),
      themes:
        survey.summary.status === 'closed' && items
          ? {
              readAt: survey.summary.themesAt ?? '2026-06-13T09:00:00.000Z',
              answers: members.filter((answer) => Object.keys(answer.draft.texts).length > 0).length,
              items,
            }
          : null,
    }
  })
  const invitedTeams = new Map<string | null, number>(
    Object.entries(invitedPer).map(([key, count]) => [teamId(key), count]),
  )
  const reached = shownGroups(areas, invitedTeams)
  const participation = keys
    .filter((key) => reached.has(key) && allowed(key))
    .map((key) => {
      const team = areas.find((row) => row.id === key)
      return {
        key,
        team: team ? { id: team.id, name: team.name, parentId: team.parentId } : null,
        invited: invitedOf(key),
        answered: membersOf(key).length,
      }
    })
  const hiddenGroups = keys.filter(
    (key) => key !== 'company' && allowed(key) && membersOf(key).length > 0 && !shown.includes(key),
  ).length
  return {
    survey: summaryOf(survey),
    minGroupSize: MIN,
    groups,
    participation,
    hiddenGroups,
    identified: readsIdentified(session) ? identifiedFor(survey) : null,
  }
}

export const climateExamples = {
  openSurvey: examples[0] as Example,
  openPulse: examples[1] as Example,
  draftPulse: examples[2] as Example,
  closedPulse: examples[3] as Example,
  closedSurvey: examples[4] as Example,
}

const exampleReasons: Record<string, string> = {
  Recomendação: 'para comparar com a última pesquisa',
  Liderança: 'é o motivo desta pesquisa',
  Time: 'o tema mais citado na última pesquisa',
  'Carga de trabalho': 'o fim do ano concentra entregas',
  Reconhecimento: 'igual à última pesquisa, para comparar',
  Desenvolvimento: 'quem entrou neste ano pergunta muito sobre isso',
  Propósito: 'igual à última pesquisa, para comparar',
  Comunicação: 'a reorganização mudou quem avisa o quê',
  'Bem-estar': 'igual à última pesquisa, para comparar',
}

export function exampleProposal(input: ProposalInput): SurveyProposal {
  const asksPulse = /pulso|carga|rápid/i.test(input.objective ?? '')
  const kind = input.kind ?? (asksPulse ? 'pulse' : 'survey')
  const topics = new Map<string, Question[]>()
  const closing: Question[] = []
  for (const question of starterQuestions[kind]) {
    if (question.kind === 'open' || !question.topic) closing.push(question)
    else topics.set(question.topic, [...(topics.get(question.topic) ?? []), question])
  }
  return {
    source: 'agent',
    kind,
    kindReason: input.kind
      ? null
      : kind === 'pulse'
        ? 'O objetivo fala de um tema só, e um pulso responde em 2 minutos.'
        : 'A última pesquisa longa foi em junho. Esta cobre o 2º semestre inteiro.',
    name: kind === 'pulse' ? 'Pulso sobre carga de trabalho' : 'Clima do 2º semestre',
    objective: input.objective?.trim() || 'Entender como as pessoas chegam ao fim do ano.',
    themes: [...topics].map(([topic, questions]) => ({
      topic,
      reason: exampleReasons[topic] ?? null,
      questions,
    })),
    closing,
    teamIds: null,
    audienceReason:
      kind === 'pulse'
        ? 'a carga de trabalho pesa em todos os times no fim do ano'
        : 'a pesquisa é sobre liderança e time',
    opensOn: '2026-12-17',
    closesOn: kind === 'pulse' ? '2026-12-21' : '2026-12-28',
    minGroupSize: MIN,
  }
}

const exampleRewrites: Record<string, string> = {
  'Minha liderança me apoia quando eu preciso.':
    'Quando preciso, consigo falar com a minha liderança na mesma semana.',
  'Recebo feedback que me ajuda a melhorar.':
    'Minha liderança me dá retorno sobre o meu trabalho com frequência.',
}

export function exampleQuestion(input: QuestionInput): Question {
  const taken = new Set(input.existing.map((question) => question.key))
  let index = input.existing.length + 1
  while (taken.has(`question_${index}`)) index += 1
  const text = input.current
    ? (exampleRewrites[input.current] ?? 'Tenho clareza sobre as prioridades do meu time neste mês.')
    : `Tenho o que preciso para trabalhar bem com ${input.topic?.toLowerCase() ?? 'o meu time'}.`
  return { key: `question_${index}`, kind: 'scale', topic: input.topic, text }
}
