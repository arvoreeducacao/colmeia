import { fixtureSession } from '../../session/fixture-session.js'
import type {
  PastArea,
  PastFeedbackDetail,
  PastOverview,
  PastReview,
  PastReviewDetail,
  PastSurveyDetail,
} from './api.js'

const cycle = (year: number) => ({
  id: year,
  name: `Avaliação ${year}`,
  startsOn: `${year}-01-01`,
  endsOn: `${year}-06-30`,
})
const person = (name: string, left = false) => ({ id: left ? null : name, name, left })
const review = (id: number, name: string, year: number, extra: Partial<PastReview> = {}): PastReview => ({
  id,
  cycle: cycle(year),
  person: person(name),
  own: false,
  released: true,
  ...extra,
})

export const exampleReviews: PastReview[] = [
  review(1, 'Rafaela Monteiro', 2026),
  review(2, 'Tomás Figueira', 2026, { released: false }),
  review(3, 'Dora Camargo', 2023, { person: person('Dora Camargo', true) }),
  review(4, 'Ícaro Bastos', 2023),
  review(5, 'Lívia Sampaio', 2022),
]

export const exampleFeedback: PastFeedbackDetail = {
  id: 1,
  giver: person('Ícaro Bastos'),
  receiver: person('Rafaela Monteiro'),
  kind: 'positive',
  givenOn: '2026-05-04',
  hasText: true,
  text: 'A apresentação para a escola ficou clara e respondeu às dúvidas da coordenação antes da pergunta.',
}

export const exampleSurvey: PastSurveyDetail = {
  id: 1,
  name: 'Pesquisa de clima 2026',
  startsOn: '2026-08-24',
  endsOn: '2026-09-11',
  answered: 133,
  questions: [
    {
      text: 'Tenho clareza do que esperam de mim',
      kind: 'scale',
      category: 'Clareza',
      answered: 131,
      score: 4.1,
      options: [
        { label: 'Concordo', count: 94 },
        { label: 'Neutro', count: 24 },
        { label: 'Discordo', count: 13 },
      ],
    },
    {
      text: 'O que mudaria no seu dia a dia?',
      kind: 'open',
      category: null,
      answered: 88,
      score: null,
      options: [],
    },
    {
      text: 'Como avalia o apoio na mudança de área?',
      kind: 'scale',
      category: null,
      answered: 0,
      score: null,
      options: [],
    },
  ],
}

export const exampleOverview: PastOverview = {
  reviews: exampleReviews,
  feedbacks: [
    exampleFeedback,
    {
      ...exampleFeedback,
      id: 2,
      kind: 'constructive',
      givenOn: '2026-07-20',
      receiver: person('Tomás Figueira'),
      hasText: false,
    },
  ],
  surveys: [exampleSurvey],
}

const self = { id: fixtureSession.person.id, name: 'Marta', left: false }

export const exampleOverviews: Record<PastArea, PastOverview> = {
  all: exampleOverview,
  mine: {
    reviews: [2026, 2023].map((year, index) =>
      review(index + 11, self.name, year, { person: self, own: true }),
    ),
    feedbacks: [
      { ...exampleFeedback, id: 11, receiver: self },
      { ...exampleFeedback, id: 12, kind: 'constructive', givenOn: '2026-07-20', giver: self },
    ],
    surveys: null,
  },
  team: { reviews: exampleReviews.slice(0, 2), feedbacks: [], surveys: null },
}

export const exampleReview: PastReviewDetail = {
  ...review(1, 'Rafaela Monteiro', 2026),
  result: {
    average: 3.6,
    zone: 'Atende',
    scaleMax: 5,
    criteria: [
      {
        name: 'Entrega de resultados',
        detail: null,
        average: 3.7,
        self: 4,
        leader: 3.5,
        comments: [
          {
            text: 'Antecipa os riscos do projeto e avisa cedo quando o prazo muda.',
            author: 'Ícaro Bastos',
          },
          {
            text: 'Pode dividir mais o trabalho com o time antes de assumir sozinha.',
            author: 'Lívia Sampaio',
          },
        ],
      },
      {
        name: 'Colaboração',
        detail: null,
        average: 3.4,
        self: 3,
        leader: 3.5,
        comments: [{ text: 'Explica com calma e registra o que foi combinado.', author: 'Tomás Figueira' }],
      },
    ],
  },
}
