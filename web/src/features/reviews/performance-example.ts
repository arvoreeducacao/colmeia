import { canReadAssessment } from '../../../../src/core/policy.js'
import { exampleOrg, examplePeopleIds } from '../../../../src/org/fixtures.js'
import { reportingLines } from '../../../../src/profile/source.js'
import { starterModel } from '../../../../src/reviews/performance/model.js'
import { ApiError } from '../../api/fetch-json.js'
import type { Session } from '../../session/session.js'
import type {
  CalibrationSuggestion,
  Cycle,
  CycleDetail,
  Draft,
  MyReview,
  Proposal,
  Review,
  ReviewRow,
  ReviewToSign,
  SelfReview,
} from './performance-api.js'

const idOf = (key: string) => examplePeopleIds[key] ?? key

const brief = (key: string) => {
  const row = exampleOrg.people.find((person) => person.id === idOf(key))
  return { id: idOf(key), name: row?.name ?? key, preferredName: null }
}

const person = (key: string, positionTitle: string, startDate: string) => ({
  ...brief(key),
  positionTitle,
  teamName: 'Novos Negócios',
  startDate,
})

const openCycle: Cycle = {
  id: '5b2d8f4a-6c1e-4a3b-9d7f-1e3c5a7b9d01',
  name: 'Avaliação do 2º semestre',
  periodStart: '2026-07-01',
  periodEnd: '2026-12-31',
  signBy: '2026-12-20',
  calibrationOn: '2026-12-22',
  conversationsBy: '2027-01-15',
  minTenureDays: 90,
  selfReview: true,
  model: starterModel,
  status: 'open',
  openedAt: '2026-12-10T12:00:00.000Z',
  closedAt: null,
}

const pastCycle: Cycle = {
  ...openCycle,
  id: '8e4a1c3d-2b5f-4d6a-8c9e-3f5a7c9e1b02',
  name: 'Avaliação do 1º semestre',
  periodStart: '2026-01-01',
  periodEnd: '2026-06-30',
  signBy: '2026-07-10',
  calibrationOn: '2026-07-14',
  conversationsBy: '2026-07-31',
  status: 'closed',
  openedAt: '2026-07-01T12:00:00.000Z',
  closedAt: '2026-08-02T12:00:00.000Z',
}

const draftCycle: Cycle = {
  ...openCycle,
  id: '2c6e8a0b-4d3f-4e5a-9b1c-5d7f9b1d3e03',
  name: 'Avaliação de 2027',
  periodStart: '2027-01-01',
  periodEnd: '2027-06-30',
  signBy: '2027-07-10',
  calibrationOn: '2027-07-14',
  conversationsBy: '2027-07-31',
  status: 'draft',
  openedAt: null,
  closedAt: null,
}

const diegoDraft: Draft = {
  criteria: [
    {
      key: 'result',
      level: 'above',
      text: 'Bateu a meta de reuniões em 5 dos 6 meses e abriu a carteira de redes municipais.',
      evidence: [
        {
          kind: 'results_meeting',
          at: '2026-11-04',
          label: 'Reunião de resultado de outubro',
          conversationId: null,
          quote: null,
        },
        {
          kind: 'one_on_one',
          at: '2026-11-12',
          label: '1:1 com Lívia',
          conversationId: 'conv-1',
          quote: 'Quero assumir a carteira de redes.',
        },
      ],
    },
    {
      key: 'autonomy',
      level: 'meets',
      text: 'Resolve a agenda sozinho e pede ajuda quando a proposta foge do padrão.',
      evidence: [
        {
          kind: 'one_on_one',
          at: '2026-09-18',
          label: '1:1 com Lívia',
          conversationId: 'conv-2',
          quote: null,
        },
      ],
    },
    {
      key: 'collaboration',
      level: 'above',
      text: 'Acompanhou os dois SDRs que chegaram em outubro nas primeiras ligações.',
      evidence: [
        {
          kind: 'feedback',
          at: '2026-10-21',
          label: 'Elogio de Nina Castro',
          conversationId: 'conv-3',
          quote: 'Ouvir as ligações dele me ajudou a montar meu roteiro.',
        },
      ],
    },
    {
      key: 'communication',
      level: 'above',
      text: 'Combina o próximo passo por escrito depois de cada reunião.',
      evidence: [
        { kind: 'note', at: '2026-08-30', label: 'Nota do time de Gente', conversationId: null, quote: null },
      ],
    },
  ],
  strongest: 'Ensina quem chega: os dois SDRs novos bateram a rampa com ele.',
  toDevelop: 'Negociar com rede grande sem passar a ligação para o closer.',
}

const diegoReview: Review = {
  id: 'f1a3c5e7-9b2d-4f6a-8c0e-2a4c6e8a0b11',
  cycle: openCycle,
  person: person('diego', 'SDR', '2024-02-01'),
  reviewer: brief('livia'),
  status: 'to_sign',
  excludedReason: null,
  suggestion: diegoDraft,
  content: {
    criteria: diegoDraft.criteria.map(({ key, level, text }) =>
      key === 'communication' ? { key, level: 'meets', text } : { key, level, text },
    ),
    strongest: diegoDraft.strongest,
    toDevelop: diegoDraft.toDevelop,
  },
  placement: { proposed: null, calibrated: null },
  draftedAt: '2026-12-11T09:00:00.000Z',
  signedBy: null,
  signedAt: null,
  calibratedBy: null,
  calibratedAt: null,
  closedAt: null,
  selfStatus: 'signed',
  selfReview: {
    content: {
      criteria: [
        {
          key: 'result',
          level: 'above',
          text: 'Bati a meta de reuniões em quase todos os meses do semestre.',
        },
        {
          key: 'autonomy',
          level: 'meets',
          text: 'Resolvo a agenda sozinho e peço ajuda quando a proposta foge do padrão.',
        },
        {
          key: 'collaboration',
          level: 'above',
          text: 'Acompanhei os dois SDRs novos nas primeiras ligações.',
        },
        {
          key: 'communication',
          level: 'above',
          text: 'Sempre mando o próximo passo por escrito depois da reunião.',
        },
      ],
      strongest: 'Ensinar quem chega no time.',
      toDevelop: 'Quero negociar com rede grande sem passar a ligação adiante.',
    },
    signedAt: '2026-12-15T13:00:00.000Z',
  },
  canEdit: true,
  canSign: true,
  canCalibrate: false,
  canClose: false,
}

const ninaReview: Review = {
  ...diegoReview,
  id: 'a2b4c6d8-0e1f-4a3b-9c5d-7e9f1a3b5c22',
  person: person('nina', 'SDR', '2025-03-10'),
  status: 'signed',
  suggestion: {
    ...diegoDraft,
    criteria: diegoDraft.criteria.map((criterion) => ({ ...criterion, level: 'meets', evidence: [] })),
    strongest: 'Prepara cada ligação com a ficha da escola.',
    toDevelop: 'Ganhar ritmo no fim do mês.',
  },
  content: {
    criteria: diegoDraft.criteria.map(({ key }) => ({
      key,
      level: 'meets',
      text: 'Entregou o que o cargo pede no período.',
    })),
    strongest: 'Prepara cada ligação com a ficha da escola.',
    toDevelop: 'Ganhar ritmo no fim do mês.',
  },
  placement: { proposed: { performance: 'meets', culture: 'meets' }, calibrated: null },
  signedBy: brief('livia'),
  signedAt: '2026-12-14T15:00:00.000Z',
  selfStatus: 'to_sign',
  selfReview: null,
  canEdit: false,
  canSign: false,
  canCalibrate: true,
  canClose: true,
}

const pedroReview: Review = {
  ...ninaReview,
  id: 'c3d5e7f9-1a2b-4c4d-8e6f-9a1b3c5d7e33',
  person: person('pedro', 'Closer', '2023-08-14'),
  status: 'drafting',
  selfStatus: 'drafting',
  suggestion: null,
  content: null,
  placement: { proposed: null, calibrated: null },
  draftedAt: null,
  signedBy: null,
  signedAt: null,
  canCalibrate: false,
  canClose: false,
}

const rowOf = (review: Review): ReviewRow => ({
  id: review.id,
  person: review.person,
  reviewer: review.reviewer,
  status: review.status,
  excludedReason: review.excludedReason,
  placement: review.placement.calibrated ?? review.placement.proposed,
  proposed: review.placement.proposed,
  calibrated: review.placement.calibrated,
  signedAt: review.signedAt,
  closedAt: review.closedAt,
  selfStatus: review.selfStatus,
})

const murilo: ReviewRow = {
  id: 'd4e6f8a0-2b3c-4d5e-9f7a-0b2c4d6e8f44',
  person: person('murilo', 'SDR', '2026-11-16'),
  reviewer: brief('livia'),
  status: 'excluded',
  excludedReason: 'too_new',
  placement: null,
  proposed: null,
  calibrated: null,
  signedAt: null,
  closedAt: null,
  selfStatus: null,
}

const reviews = [diegoReview, ninaReview, pedroReview]

function readable(session: Session, personId: string | undefined) {
  if (!personId) return false
  const lines = reportingLines(exampleOrg.people)
  return canReadAssessment({ personId: session.person.id, roles: session.roles }, personId, lines)
}

export function exampleReviewsToSign(): ReviewToSign[] {
  const row: ReviewRow = {
    ...rowOf(diegoReview),
    id: 'a0b1c2d3-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
    person: person('caetano', 'Analista de Gente', '2025-02-03'),
    reviewer: brief('marta'),
  }
  return [{ cycleId: openCycle.id, row }]
}

export const exampleModel = () => starterModel

export const exampleCycles = (): Cycle[] => [draftCycle, openCycle, pastCycle]

export function exampleCycle(id: string, session: Session): CycleDetail {
  const cycle = exampleCycles().find((candidate) => candidate.id === id)
  if (!cycle) throw new ApiError(404, `/api/reviews/performance/cycles/${id}`)
  const rows =
    cycle.id === openCycle.id
      ? [...reviews.map(rowOf), murilo].filter((row) => readable(session, row.person?.id))
      : []
  const counted = rows.filter((row) => row.status !== 'excluded')
  return {
    ...cycle,
    counts: {
      inCycle: counted.length,
      drafting: counted.filter((row) => row.status === 'drafting').length,
      toSign: counted.filter((row) => row.status === 'to_sign').length,
      signed: counted.filter((row) => row.status === 'signed').length,
      closed: counted.filter((row) => row.status === 'closed').length,
      excluded: rows.length - counted.length,
      selfToSign: counted.filter((row) => row.selfStatus === 'to_sign').length,
      selfSigned: counted.filter((row) => row.selfStatus === 'signed').length,
    },
    late:
      cycle.id === openCycle.id && session.roles.includes('people_team')
        ? [{ reviewer: brief('livia'), toSign: 1 }]
        : [],
    reviews: rows,
  }
}

export const exampleProposal = (): Proposal => ({
  year: 2026,
  periodStart: '2026-01-01',
  periodEnd: '2026-12-31',
  opensOn: '2026-12-17',
  signBy: '2027-01-07',
  calibrationOn: '2027-01-14',
  conversationsBy: '2027-01-28',
  minTenureDays: 90,
  selfReview: true,
  model: starterModel,
  basedOn: { id: pastCycle.id, name: pastCycle.name },
  preview: { inCycle: 152, reviewers: 31, excluded: { too_new: 14, probation: 6, no_leader: 3 } },
})

export function exampleCalibration(id: string): CalibrationSuggestion[] {
  if (id !== openCycle.id) return []
  return [
    {
      kind: 'leader_skew',
      reviewerId: idOf('livia'),
      reviewIds: [ninaReview.id],
      cell: null,
      share: 0.8,
    },
    {
      kind: 'off_evidence',
      reviewIds: [ninaReview.id],
      proposed: { performance: 'meets', culture: 'meets' },
      suggested: { performance: 'above', culture: 'meets' },
    },
  ]
}

export function exampleReview(id: string, session: Session): Review {
  const review = reviews.find((candidate) => candidate.id === id)
  if (!review) throw new ApiError(404, `/api/reviews/performance/${id}`)
  if (!readable(session, review.person?.id)) throw new ApiError(403, `/api/reviews/performance/${id}`)
  return review
}

export function exampleMine(): MyReview[] {
  return [
    {
      id: 'e5f7a9b1-3c4d-4e6f-8a0b-1c3d5e7f9a55',
      cycle: {
        id: pastCycle.id,
        name: pastCycle.name,
        periodStart: pastCycle.periodStart,
        periodEnd: pastCycle.periodEnd,
      },
      criteria: starterModel.criteria.map((criterion, index) => ({
        key: criterion.key,
        name: criterion.name,
        axis: criterion.axis,
        level: index === 0 ? 'above' : 'meets',
        text: diegoDraft.criteria[index]?.text ?? '',
        evidence: diegoDraft.criteria[index]?.evidence ?? [],
      })),
      strongest: diegoDraft.strongest,
      toDevelop: diegoDraft.toDevelop,
      closedAt: pastCycle.closedAt,
    },
  ]
}

const selfDraft: Draft = {
  criteria: [
    {
      key: 'result',
      level: 'above',
      text: 'Fechei 14 contratos no semestre, acima da meta de 12, e abri duas redes novas na região.',
      evidence: diegoDraft.criteria[0]?.evidence ?? [],
    },
    {
      key: 'autonomy',
      level: 'meets',
      text: 'Toco a minha agenda sozinha e chamo a liderança quando o desconto foge da tabela.',
      evidence: diegoDraft.criteria[1]?.evidence ?? [],
    },
    {
      key: 'collaboration',
      level: 'meets',
      text: 'Dividi os roteiros de ligação com o time, mas ainda acompanho pouco quem chega.',
      evidence: diegoDraft.criteria[2]?.evidence ?? [],
    },
    {
      key: 'communication',
      level: 'above',
      text: 'Mando o resumo e o próximo passo por escrito depois de cada reunião com escola.',
      evidence: diegoDraft.criteria[3]?.evidence ?? [],
    },
  ],
  strongest: 'Abrir conversa com rede que nunca comprou da gente.',
  toDevelop: 'Negociar contrato de rede grande sem depender do closer.',
}

export function exampleSelfReviews(): SelfReview[] {
  return [
    {
      id: '7a9c1e3f-5b6d-4f8a-9c2e-4b6d8f0a2c66',
      cycle: openCycle,
      status: 'to_sign',
      suggestion: selfDraft,
      content: {
        criteria: selfDraft.criteria.map(({ key, level, text }) =>
          key === 'collaboration'
            ? { key, level: 'above', text: 'Montei o roteiro de ligação que os dois SDRs novos usam.' }
            : { key, level, text },
        ),
        strongest: selfDraft.strongest,
        toDevelop: selfDraft.toDevelop,
      },
      draftedAt: '2026-12-11T09:00:00.000Z',
      signedAt: null,
      canEdit: true,
    },
  ]
}

export const performanceExamples = {
  openCycle,
  pastCycle,
  draftCycle,
  diegoReview,
  ninaReview,
  pedroReview,
  murilo,
}
