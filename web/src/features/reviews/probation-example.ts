import { canReadAssessment } from '../../../../src/core/policy.js'
import { exampleOrg, examplePeopleIds } from '../../../../src/org/fixtures.js'
import { reportingLines } from '../../../../src/profile/source.js'
import { ApiError } from '../../api/fetch-json.js'
import type { Session } from '../../session/session.js'
import type {
  Checkpoint,
  ListFilter,
  ProbationCandidate,
  ProbationDetail,
  ProbationSummary,
  QuestionsState,
} from './probation-api.js'

const person = (key: string, positionTitle: string, teamName: string) => {
  const id = examplePeopleIds[key] ?? key
  const row = exampleOrg.people.find((candidate) => candidate.id === id)
  return { id, name: row?.name ?? key, preferredName: null, positionTitle, teamName }
}

const brief = (key: string) => {
  const { id, name, preferredName } = person(key, '', '')
  return { id, name, preferredName }
}

const checkpointBase = {
  held: false,
  reading: null,
  readAt: null,
  decision: null,
  decisionNote: null,
  decidedBy: null,
  decidedAt: null,
  calledAt: null,
  overdueCalledAt: null,
} satisfies Partial<Checkpoint>

const diego: ProbationDetail = {
  id: '0e5c2f7a-1b3d-4c8e-9a6f-2d4b6c8e0a11',
  person: person('diego', 'SDR', 'Novos Negócios'),
  leader: brief('livia'),
  startDate: '2026-09-26',
  day: 82,
  lastDay: 90,
  endsOn: '2026-12-24',
  status: 'open',
  current: { day: 90, dueOn: '2026-12-24', status: 'ready', held: false },
  risk: true,
  waitingDecision: true,
  overdue: false,
  source: 'admission',
  partner: brief('marta'),
  closedAt: null,
  cancelReason: null,
  hiring: {
    applicationId: 'app-diego',
    openingTitle: 'SDR',
    screening: {
      score: 8.4,
      summary: 'Experiência com prospecção ativa e boa escrita.',
      criteria: [{ criterion: 'Prospecção', met: true, note: 'Dois anos em vendas para escolas.' }],
    },
    trials: [
      {
        kind: 'sales_call',
        stage: 'Ligação simulada',
        score: 8.2,
        summary: 'Contornou a objeção de preço com calma.',
        criteria: [{ label: 'Objeções', score: 8 }],
        at: '2026-09-02T15:00:00.000Z',
      },
    ],
  },
  activity: { oneOnOnes: 5, lastOneOnOneAt: '2026-12-09T13:00:00.000Z', feedbacksReceived: 3 },
  canDecide: true,
  canCancel: true,
  checkpoints: [
    {
      ...checkpointBase,
      id: 'cp-diego-45',
      day: 45,
      askOn: '2026-10-30',
      readOn: '2026-11-04',
      dueOn: '2026-11-09',
      status: 'decided',
      checkins: [
        {
          respondent: 'person',
          person: brief('diego'),
          askedAt: '2026-10-30T12:00:00.000Z',
          answeredAt: '2026-10-30T14:10:00.000Z',
          answer: 'Estou gostando do time. Ainda me perco no funil do CRM.',
        },
        {
          respondent: 'leader',
          person: brief('livia'),
          askedAt: '2026-10-30T12:00:00.000Z',
          answeredAt: '2026-10-31T11:20:00.000Z',
          answer: 'Aprende rápido e pede ajuda na hora certa.',
        },
      ],
      reading: {
        rows: [
          { topic: 'Ligação', atHiring: '8,2 na ligação simulada', today: 'No ritmo da meta', signal: 'ok' },
          { topic: 'Ferramentas', atHiring: null, today: 'Ainda se perde no funil do CRM', signal: 'watch' },
        ],
        risk: false,
        riskReason: null,
        suggestion: 'Uma sessão curta sobre o funil do CRM.',
        summary: 'Começo no ritmo, com uma dúvida de ferramenta que tem solução simples.',
      },
      readAt: '2026-11-03T09:00:00.000Z',
      decision: 'continue',
      decisionNote: 'Seguimos. Combinei a sessão do funil.',
      decidedBy: brief('livia'),
      decidedAt: '2026-11-06T16:40:00.000Z',
    },
    {
      ...checkpointBase,
      id: 'cp-diego-90',
      day: 90,
      askOn: '2026-12-14',
      readOn: '2026-12-19',
      dueOn: '2026-12-24',
      status: 'ready',
      checkins: [
        {
          respondent: 'person',
          person: brief('diego'),
          askedAt: '2026-12-14T12:00:00.000Z',
          answeredAt: '2026-12-14T15:30:00.000Z',
          answer: 'Não entendi como a meta de ligações é contada.',
        },
        {
          respondent: 'leader',
          person: brief('livia'),
          askedAt: '2026-12-14T12:00:00.000Z',
          answeredAt: '2026-12-15T10:05:00.000Z',
          answer: 'O ritmo caiu nas últimas semanas.',
        },
      ],
      reading: {
        rows: [
          {
            topic: 'Ligação',
            atHiring: '8,2 na ligação simulada; contornou preço bem',
            today: '31 ligações por dia, meta de 45',
            signal: 'risk',
          },
          {
            topic: 'Ferramentas',
            atHiring: 'Boa escrita na triagem',
            today: 'Monta a lista de escolas sozinho',
            signal: 'ok',
          },
          {
            topic: 'Clareza da meta',
            atHiring: null,
            today: 'Disse que não entendeu como a meta é contada',
            signal: 'watch',
          },
        ],
        risk: true,
        riskReason: 'O ritmo de ligações está abaixo da meta, e a regra da meta não ficou clara.',
        suggestion: 'Uma conversa a três, com a regra da meta na mesa.',
        summary:
          'Bom na ferramenta e na escrita; o ritmo caiu e a meta precisa ficar clara antes da decisão.',
      },
      readAt: '2026-12-15T11:00:00.000Z',
    },
  ],
}

const nina: ProbationDetail = {
  id: '3a7d9b1c-5e2f-4a6b-8c0d-4f6a8b0c2e33',
  person: person('nina', 'SDR', 'Novos Negócios'),
  leader: brief('livia'),
  startDate: '2026-11-05',
  day: 42,
  lastDay: 90,
  endsOn: '2027-02-02',
  status: 'open',
  current: { day: 45, dueOn: '2026-12-19', status: 'asking', held: true },
  risk: null,
  waitingDecision: false,
  overdue: false,
  source: 'people_team',
  partner: brief('marta'),
  closedAt: null,
  cancelReason: null,
  hiring: null,
  activity: { oneOnOnes: 2, lastOneOnOneAt: '2026-12-02T13:00:00.000Z', feedbacksReceived: 0 },
  canDecide: true,
  canCancel: true,
  checkpoints: [
    {
      ...checkpointBase,
      id: 'cp-nina-45',
      day: 45,
      askOn: '2026-12-09',
      readOn: '2026-12-14',
      dueOn: '2026-12-19',
      status: 'asking',
      held: true,
      checkins: [
        {
          respondent: 'person',
          person: brief('nina'),
          askedAt: null,
          answeredAt: null,
          answer: null,
        },
        {
          respondent: 'leader',
          person: brief('livia'),
          askedAt: null,
          answeredAt: null,
          answer: null,
        },
      ],
    },
    {
      ...checkpointBase,
      id: 'cp-nina-90',
      day: 90,
      askOn: '2027-01-23',
      readOn: '2027-01-28',
      dueOn: '2027-02-02',
      status: 'scheduled',
      held: true,
      checkins: [],
    },
  ],
}

const pedro: ProbationDetail = {
  ...nina,
  id: '6c1e3a5b-7d9f-4b2c-8e4a-6b8d0f2a4c55',
  person: person('pedro', 'Closer', 'Novos Negócios'),
  startDate: '2026-07-01',
  day: 90,
  endsOn: '2026-09-28',
  status: 'confirmed',
  current: null,
  source: 'admission',
  closedAt: '2026-09-25T14:00:00.000Z',
  canDecide: false,
  canCancel: false,
  checkpoints: [],
}

const details = [diego, nina, pedro]

function readable(session: Session) {
  const lines = reportingLines(exampleOrg.people)
  const viewer = { personId: session.person.id, roles: session.roles }
  return details.filter((detail) => detail.person && canReadAssessment(viewer, detail.person.id, lines))
}

const summaryOf = ({
  source: _source,
  partner: _partner,
  closedAt: _closedAt,
  cancelReason: _cancelReason,
  hiring: _hiring,
  activity: _activity,
  canDecide: _canDecide,
  canCancel: _canCancel,
  checkpoints: _checkpoints,
  ...summary
}: ProbationDetail): ProbationSummary => summary

export function exampleList(status: ListFilter, session: Session): ProbationSummary[] {
  return readable(session)
    .filter((detail) => status === 'all' || detail.status === 'open')
    .map(summaryOf)
}

export function exampleDetail(id: string, session: Session): ProbationDetail {
  const found = details.find((detail) => detail.id === id)
  if (!found) throw new ApiError(404, `/api/reviews/probation/${id}`)
  if (!readable(session).includes(found)) throw new ApiError(403, `/api/reviews/probation/${id}`)
  return found
}

const candidates: ProbationCandidate[] = [
  {
    person: person('tiago', 'Executivo de Contas', 'Renovação'),
    leader: brief('sofia'),
    startDate: '2026-12-01',
    day: 17,
    nextCheckpoint: { day: 45, dueOn: '2027-01-14' },
  },
  {
    person: person('clara', 'Executiva de Contas', 'Renovação'),
    leader: brief('sofia'),
    startDate: '2026-11-03',
    day: 45,
    nextCheckpoint: { day: 90, dueOn: '2027-01-31' },
  },
]

export function exampleCandidates(session: Session): ProbationCandidate[] {
  if (!session.roles.includes('people_team')) throw new ApiError(403, '/api/reviews/probation/candidates')
  return candidates
}

export const probationExamples = { diego, nina, pedro }

export const exampleQuestions = (): QuestionsState => ({
  person: {
    questions: [],
    approvedAt: null,
    draft: {
      suggested: true,
      questions: [
        'O trabalho do dia a dia é o que você esperava quando entrou? O que está diferente?',
        'Você sabe o que se espera de você e como o seu trabalho é avaliado?',
        'Como está a sua relação com o time?',
        'O que você quer aprender ou assumir nos próximos três meses?',
      ],
    },
  },
  leader: {
    questions: [],
    approvedAt: null,
    draft: {
      suggested: true,
      questions: [
        'O que a pessoa já faz sem ajuda e em que ainda precisa de apoio?',
        'O que vocês combinaram na chegada aconteceu? O que ficou para trás?',
        'Como a pessoa recebe feedback e trabalha com o time?',
        'Você recomenda que a pessoa continue depois dos 90 dias? Por quê?',
      ],
    },
  },
})
