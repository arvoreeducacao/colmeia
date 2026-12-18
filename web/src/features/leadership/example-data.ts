import { starterRubric } from '../../../../src/conversations/rubric.js'
import { fixtureSession } from '../../session/fixture-session.js'
import type {
  CalendarItem,
  ConductAlert,
  Contact,
  Conversation,
  CriterionAggregate,
  LeaderAlert,
  LeaderContent,
  LeaderSummary,
  Leaders,
  LeaderView,
  Mine,
  PeriodKey,
  PersonBrief,
  Rubric,
} from './api.js'

const DAY = 24 * 60 * 60 * 1000
const periodDays: Record<PeriodKey, number> = { '15d': 15, month: 30, quarter: 90 }

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const person = (n: number, name: string): PersonBrief => ({ id: id(n), name, preferredName: null })
const daysAgo = (days: number, hour = 14) => {
  const date = new Date(Date.now() - 3 * 60 * 60 * 1000 - days * DAY)
  date.setUTCHours(hour + 3, 0, 0, 0)
  return date.toISOString()
}

const viewerId = fixtureSession.person.id

type Seed = {
  leader: PersonBrief
  positionTitle: string
  teamName: string
  reports: { who: PersonBrief; days: number | null; channel: Contact['channel'] }[]
  score: number | null
  previousScore: number | null
  oneOnOnes: number
  resultsMeetings: number
  feedbacks: [number, number]
  met: Record<string, [number, number]>
}

const seeds: Seed[] = [
  {
    leader: {
      id: viewerId,
      name: fixtureSession.person.name,
      preferredName: fixtureSession.person.preferredName,
    },
    positionTitle: 'Coordenadora de Pessoas',
    teamName: 'Pessoas',
    reports: [
      { who: person(101, 'Caetano Brandão'), days: 1, channel: 'meeting' },
      { who: person(102, 'Débora Falcão'), days: 3, channel: 'meeting' },
      { who: person(103, 'Elias Moura'), days: 6, channel: 'chat' },
      { who: person(104, 'Flávia Rangel'), days: 19, channel: 'meeting' },
    ],
    score: 7.1,
    previousScore: 6.4,
    oneOnOnes: 3,
    resultsMeetings: 1,
    feedbacks: [2, 1],
    met: { result: [2, 2], agreement: [1, 2], attention: [2, 2], agenda: [1, 2] },
  },
  {
    leader: person(201, 'Inês Barreto'),
    positionTitle: 'Coordenadora de Atendimento',
    teamName: 'Atendimento',
    reports: [
      { who: person(211, 'Gael Nogueira'), days: 2, channel: 'meeting' },
      { who: person(212, 'Heloísa Prates'), days: 4, channel: 'meeting' },
      { who: person(213, 'Ícaro Teles'), days: 5, channel: 'meeting' },
      { who: person(214, 'Joana Vilela'), days: 8, channel: 'chat' },
      { who: person(215, 'Kauã Siqueira'), days: 9, channel: 'meeting' },
    ],
    score: 8.6,
    previousScore: 8.2,
    oneOnOnes: 5,
    resultsMeetings: 2,
    feedbacks: [9, 7],
    met: { result: [5, 5], agreement: [4, 5], attention: [4, 5], agenda: [3, 5] },
  },
  {
    leader: person(301, 'Rodrigo Saldanha'),
    positionTitle: 'Coordenador de Vendas',
    teamName: 'Vendas',
    reports: [
      { who: person(311, 'Laís Correia'), days: 1, channel: 'meeting' },
      { who: person(312, 'Murilo Pacheco'), days: 2, channel: 'chat' },
      { who: person(313, 'Noemi Campos'), days: 17, channel: 'meeting' },
      { who: person(314, 'Otto Rezende'), days: 22, channel: 'meeting' },
      { who: person(315, 'Pietra Lacerda'), days: 34, channel: 'chat' },
      { who: person(316, 'Quirino Batista'), days: 3, channel: 'meeting' },
    ],
    score: 5.8,
    previousScore: 6.9,
    oneOnOnes: 4,
    resultsMeetings: 2,
    feedbacks: [6, 1],
    met: { result: [3, 4], agreement: [1, 4], attention: [3, 4], agenda: [1, 4] },
  },
  {
    leader: person(401, 'Tomás Ferraz'),
    positionTitle: 'Líder de Engenharia',
    teamName: 'Engenharia',
    reports: [
      { who: person(411, 'Raíssa Dantas'), days: 4, channel: 'meeting' },
      { who: person(412, 'Saulo Meireles'), days: 7, channel: 'meeting' },
      { who: person(413, 'Tainá Vasconcelos'), days: 11, channel: 'chat' },
    ],
    score: 7.9,
    previousScore: null,
    oneOnOnes: 3,
    resultsMeetings: 1,
    feedbacks: [2, 1],
    met: { result: [3, 3], agreement: [2, 3], attention: [2, 3], agenda: [2, 3] },
  },
  {
    leader: person(501, 'Lívia Monteiro'),
    positionTitle: 'Coordenadora Financeira',
    teamName: 'Financeiro',
    reports: [
      { who: person(511, 'Ulisses Barros'), days: null, channel: null },
      { who: person(512, 'Valéria Antunes'), days: 12, channel: 'note' },
    ],
    score: null,
    previousScore: 6.0,
    oneOnOnes: 0,
    resultsMeetings: 0,
    feedbacks: [0, 0],
    met: {},
  },
]

const noConversationDays = 30

export function weeksFor(ago: number | null): number[] {
  const weeks = Array.from({ length: 12 }, () => 0)
  if (ago === null) return weeks
  for (let index = 11 - Math.floor(ago / 7); index >= 0; index -= 2) weeks[index] = 1
  return weeks
}

const feedbackShare = [0.75, 0.4, 0.85, 0.9]

function summaryOf(seed: Seed, period: PeriodKey): LeaderSummary {
  const days = periodDays[period]
  const contacts: Contact[] = seed.reports.map(({ who, days: ago, channel }) => {
    const daysWithout = ago ?? 41
    return {
      person: who,
      lastAt: ago === null ? null : daysAgo(ago),
      channel,
      kind: channel === 'meeting' ? 'one_on_one' : channel === null ? null : 'other',
      daysWithout,
      late: daysWithout > noConversationDays,
      inPeriod: ago !== null && ago <= days,
      weeks: weeksFor(ago),
    }
  })
  const oneOnOne = starterRubric.parts.one_on_one.criteria
  const criteria: CriterionAggregate[] = oneOnOne.map((criterion) => {
    const [met, total] = seed.met[criterion.key] ?? [0, 0]
    return { part: 'one_on_one', key: criterion.key, name: criterion.name, met, total }
  })
  const late = contacts.filter((contact) => contact.late)
  const alerts: LeaderAlert[] = []
  if (late.length) {
    alerts.push({
      kind: 'no_conversation',
      people: late.length,
      days: Math.max(...late.map((contact) => contact.daysWithout ?? 0)),
    })
  }
  for (const item of criteria) {
    if (item.total >= 2 && item.met / item.total < 0.5) {
      alerts.push({ kind: 'weak_criterion', part: item.part, key: item.key, name: item.name })
    }
  }
  const agenda = criteria.find((item) => item.key === 'agenda')
  return {
    leader: { ...seed.leader, positionTitle: seed.positionTitle, teamName: seed.teamName },
    people: seed.reports.length,
    talkedWith: contacts.filter((contact) => contact.inPeriod).length,
    contacts,
    score: seed.score,
    previousScore: seed.previousScore,
    meetings: { oneOnOnes: seed.oneOnOnes, resultsMeetings: seed.resultsMeetings },
    feedbacks: {
      given: seed.feedbacks[0],
      withExample: seed.feedbacks[1],
      criteria: starterRubric.parts.feedback.criteria.map((criterion, index) => ({
        key: criterion.key,
        name: criterion.name,
        met:
          index === 0 ? seed.feedbacks[1] : Math.round(seed.feedbacks[0] * (feedbackShare[index % 4] ?? 0.5)),
        total: seed.feedbacks[0],
      })),
    },
    agenda: { oneOnOnes: agenda?.total ?? 0, withAgenda: agenda?.met ?? 0 },
    criteria,
    alerts,
  }
}

function periodOf(period: PeriodKey) {
  const days = periodDays[period]
  return { key: period, from: daysAgo(days, 0), to: new Date().toISOString(), days }
}

const sortByName = (rows: LeaderSummary[]) =>
  [...rows].sort((a, b) => a.leader.name.localeCompare(b.leader.name))

export function leadersExample(period: PeriodKey = '15d'): Leaders {
  const rows = sortByName(seeds.map((seed) => summaryOf(seed, period)))
  const scores = rows.flatMap((row) => (row.score === null ? [] : [row.score]))
  return {
    period: periodOf(period),
    rubric: { version: 1 },
    totals: {
      leaders: rows.length,
      talkedWithEveryone: rows.filter((row) => row.people > 0 && row.talkedWith === row.people).length,
      averageScore: scores.length
        ? Math.round((scores.reduce((sum, value) => sum + value, 0) / scores.length) * 10) / 10
        : null,
      feedbacks: {
        given: rows.reduce((sum, row) => sum + row.feedbacks.given, 0),
        withExample: rows.reduce((sum, row) => sum + row.feedbacks.withExample, 0),
      },
      agenda: {
        oneOnOnes: rows.reduce((sum, row) => sum + row.agenda.oneOnOnes, 0),
        withAgenda: rows.reduce((sum, row) => sum + row.agenda.withAgenda, 0),
      },
    },
    leaders: rows,
  }
}

export const exampleConversationIds = { first: id(901), second: id(902), third: id(903), results: id(904) }

const ownContent: LeaderContent = {
  meetings: [
    {
      id: exampleConversationIds.first,
      kind: 'one_on_one',
      heldAt: daysAgo(1),
      minutes: 31,
      person: person(101, 'Caetano Brandão'),
      score: 6.5,
      criteria: [
        { key: 'result', name: 'Falou de resultado', met: true, at: 1110 },
        { key: 'agreement', name: 'Saiu com combinado e prazo', met: false, at: null },
        { key: 'attention', name: 'Ponto de atenção claro', met: true, at: 1110 },
        { key: 'agenda', name: 'Liderado trouxe pauta', met: true, at: 130 },
      ],
    },
    {
      id: exampleConversationIds.results,
      kind: 'results_meeting',
      heldAt: daysAgo(2, 10),
      minutes: 45,
      person: null,
      score: 8,
      criteria: [
        { key: 'result', name: 'Olhou o número do time', met: true, at: 240 },
        { key: 'agreement', name: 'Saiu com combinado e prazo', met: true, at: 2400 },
        { key: 'attention', name: 'Ponto de atenção claro', met: false, at: null },
      ],
    },
    {
      id: exampleConversationIds.second,
      kind: 'one_on_one',
      heldAt: daysAgo(3),
      minutes: 28,
      person: person(102, 'Débora Falcão'),
      score: 8,
      criteria: [
        { key: 'result', name: 'Falou de resultado', met: true, at: 300 },
        { key: 'agreement', name: 'Saiu com combinado e prazo', met: true, at: 1500 },
        { key: 'attention', name: 'Ponto de atenção claro', met: true, at: 900 },
        { key: 'agenda', name: 'Liderado trouxe pauta', met: false, at: null },
      ],
    },
    {
      id: exampleConversationIds.third,
      kind: 'one_on_one',
      heldAt: daysAgo(19),
      minutes: 22,
      person: person(104, 'Flávia Rangel'),
      score: 4.5,
      criteria: [
        { key: 'result', name: 'Falou de resultado', met: false, at: null },
        { key: 'agreement', name: 'Saiu com combinado e prazo', met: false, at: null },
        { key: 'attention', name: 'Ponto de atenção claro', met: true, at: 600 },
        { key: 'agenda', name: 'Liderado trouxe pauta', met: true, at: 60 },
      ],
    },
  ],
  feedbacks: [
    {
      id: id(951),
      conversationId: exampleConversationIds.first,
      receiver: person(101, 'Caetano Brandão'),
      givenAt: daysAgo(1),
      quote:
        'Na apresentação de terça você abriu pelo número e o time entendeu na hora. Faz igual na de sexta.',
      criteria: [
        { key: 'example', name: 'Exemplo concreto', met: true },
        { key: 'next_step', name: 'Próximo passo', met: true },
      ],
      suggestion: null,
    },
    {
      id: id(952),
      conversationId: exampleConversationIds.second,
      receiver: person(102, 'Débora Falcão'),
      givenAt: daysAgo(3),
      quote: 'Você precisa se organizar melhor.',
      criteria: [
        { key: 'example', name: 'Exemplo concreto', met: false },
        { key: 'next_step', name: 'Próximo passo', met: false },
      ],
      suggestion:
        'O relatório de quinta chegou depois da reunião. Na próxima semana, manda na quarta à tarde?',
    },
  ],
}

const within = (iso: string, days: number) => Date.now() - new Date(iso).getTime() <= days * DAY

const contentIn = (days: number): LeaderContent => ({
  meetings: ownContent.meetings.filter((meeting) => within(meeting.heldAt, days)),
  feedbacks: ownContent.feedbacks.filter((feedback) => within(feedback.givenAt, days)),
})

export function leaderExample(leaderId: string, period: PeriodKey, viewer: string): LeaderView {
  const seed = seeds.find((item) => item.leader.id === leaderId) ?? (seeds[1] as Seed)
  return {
    period: periodOf(period),
    rubric: { version: 1 },
    summary: summaryOf(seed, period),
    content: seed.leader.id === viewer ? contentIn(periodDays[period]) : null,
    calendar: calendarOf(seed),
  }
}

function calendarOf(seed: Seed): CalendarItem[] {
  const items = seed.reports.slice(0, 4).flatMap(({ who }, index) =>
    [-14, -7, 0, 7, 14].map((offset): CalendarItem => {
      const back = 3 - index - offset
      const status = back <= 0 ? 'scheduled' : index === 2 && offset === -7 ? 'cancelled' : 'held'
      return { person: who, startsAt: daysAgo(back, 10 + index), status }
    }),
  )
  return items.sort((a, b) => a.startsAt.localeCompare(b.startsAt))
}

export function mineExample(period: PeriodKey = '15d'): Mine {
  const days = periodDays[period]
  return {
    period: periodOf(period),
    conversations: [
      ...ownContent.meetings.map((meeting) => ({
        id: meeting.id,
        kind: meeting.kind,
        heldAt: meeting.heldAt,
        minutes: meeting.minutes,
        role: 'leader' as const,
        with: meeting.person
          ? [meeting.person]
          : [person(101, 'Caetano Brandão'), person(102, 'Débora Falcão')],
        score: meeting.score,
      })),
      {
        id: id(905),
        kind: 'one_on_one' as const,
        heldAt: daysAgo(5, 11),
        minutes: 35,
        role: 'led' as const,
        with: [person(601, 'Sílvio Araújo')],
        score: 7.5,
      },
    ].filter((item) => Date.now() - new Date(item.heldAt).getTime() <= days * DAY),
  }
}

export function conversationExample(conversationId: string): Conversation {
  const meeting =
    ownContent.meetings.find((item) => item.id === conversationId) ??
    (ownContent.meetings[0] as LeaderContent['meetings'][number])
  const lead: PersonBrief = {
    id: viewerId,
    name: fixtureSession.person.name,
    preferredName: fixtureSession.person.preferredName,
  }
  const other = meeting.person
  const part = meeting.kind === 'results_meeting' ? 'results_meeting' : 'one_on_one'
  const details = starterRubric.parts[part].criteria
  return {
    id: meeting.id,
    channel: 'meeting',
    kind: meeting.kind,
    heldAt: meeting.heldAt,
    minutes: meeting.minutes,
    link: null,
    leader: lead,
    person: other,
    participants: other
      ? [lead, other]
      : [lead, person(101, 'Caetano Brandão'), person(102, 'Débora Falcão')],
    rubricVersion: 1,
    score: meeting.score,
    criteria: meeting.criteria.map((criterion) => ({
      ...criterion,
      detail: details.find((item) => item.key === criterion.key)?.detail ?? null,
      note: criterion.met ? null : 'A conversa terminou sem dizer quem faz o quê e até quando.',
    })),
    agreements: meeting.criteria.some((criterion) => criterion.key === 'agreement' && criterion.met)
      ? ['Revisar o plano de integração até sexta']
      : [],
    feedbacks: ownContent.feedbacks
      .filter((feedback) => feedback.conversationId === meeting.id)
      .map((feedback) => ({
        id: feedback.id,
        giver: lead,
        receiver: feedback.receiver,
        at: 402,
        quote: feedback.quote,
        criteria: feedback.criteria,
        suggestion: feedback.suggestion,
      })),
  }
}

export function rubricExample(): Rubric {
  const starter = {
    version: 1,
    definition: starterRubric,
    source: 'starter' as const,
    savedBy: null,
    savedAt: daysAgo(12),
    publishedBy: viewerId,
    publishedAt: daysAgo(10),
    effectiveFrom: daysAgo(9).slice(0, 10),
  }
  return { current: starter, draft: null, versions: [starter] }
}

export function conductAlertsExample(): ConductAlert[] {
  return [
    {
      id: id(971),
      kind: 'conduct',
      conversationId: id(906),
      heldAt: daysAgo(2, 16),
      atSecond: 1325,
      moments: [1325],
      link: null,
      participants: [person(301, 'Rodrigo Saldanha'), person(314, 'Otto Rezende')],
      category: 'humiliation',
      reason: 'Rodrigo ridiculariza Otto diante do grupo por um erro de entrega, em tom de deboche.',
      sealed: null,
      raisedAt: daysAgo(2, 17),
      seenAt: null,
    },
  ]
}
