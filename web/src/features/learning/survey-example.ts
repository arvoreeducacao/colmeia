import type { SurveyReport, SurveyThemes } from './survey-api.js'
import { surveyMessages } from './survey-messages.js'

export const surveyQuestionsExample = surveyMessages.starter.questions.map((question, index) => ({
  ...question,
  id: `q${index + 1}`,
}))

const rows: [string, string, number, number, number, number, string?][] = [
  ['Ana Reis', '2026-12-18', 5, 5, 5, 4, 'A semana foi leve, dava para ver mais coisa no segundo dia.'],
  ['Noa Freitas', '2026-12-11', 5, 4, 4, 5, 'Queria conhecer meu time antes dos vídeos.'],
  ['Davi Moura', '2026-12-04', 4, 5, 4, 3, 'O acesso ao sistema só chegou na quarta.'],
  ['Téo Lins', '2026-11-27', 5, 4, 5, 2, 'O notebook chegou na terça, então a segunda foi só no celular.'],
  ['Iara Nunes', '2026-11-20', 5, 5, 3, 4, 'Mais tempo com a liderança no primeiro dia.'],
  ['Caio Prado', '2026-11-06', 4, 5, 5, 5],
]

export const surveyReportExample: SurveyReport = {
  track: { id: 'onboarding-da-empresa', title: 'Onboarding da empresa' },
  lesson: { id: 'week-survey', title: 'Pesquisa da integração' },
  questions: surveyQuestionsExample,
  answers: rows.map(([name, answeredOn, q1, q2, q3, q4, q5], index) => ({
    personId: `survey-person-${index}`,
    name,
    answeredOn,
    values: { q1, q2, q3, q4, ...(q5 ? { q5 } : {}) },
  })),
  pending: [
    { personId: 'cleo', name: 'Cléo Farias', openedOn: '2026-12-19', remindedOn: null },
    { personId: 'bel', name: 'Bel Aguiar', openedOn: '2026-12-21', remindedOn: null },
  ],
}

export const surveyThemesExample: SurveyThemes = {
  answers: rows.length,
  themes: [{ text: 'Equipamento ou acesso que chega depois do primeiro dia.', people: 2 }],
}
