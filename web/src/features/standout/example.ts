import { examplePeopleIds } from '../../../../src/org/fixtures.js'
import { defaultSettings } from '../../../../src/standout/model.js'
import type { Standout, StandoutSettings } from './api.js'

const lara = examplePeopleIds.lara as string

export const exampleSettings: StandoutSettings = { ...defaultSettings, changedBy: null, changedAt: null }

export const exampleStandout: Standout = {
  enabled: true,
  tooFewRecords: false,
  signal: {
    summary: 'Entrega acima do cargo e ensina quem chega.',
    total: 4,
    readAt: '2026-12-21T12:00:00.000Z',
    unnoticed: {
      samePositionSince: '2025-08-01T12:00:00.000Z',
      leaderSince: null,
      daysWithoutConversation: 41,
    },
    criteria: [
      {
        key: 'delivery',
        name: 'Entrega acima do combinado',
        reason: 'Passou do que o cargo pede em resultado nas duas últimas avaliações.',
        evidence: [
          {
            source: 'review',
            name: '1º semestre de 2026',
            at: '2026-07-10T12:00:00.000Z',
            to: '/reviews/cycles/cycle-example',
          },
          { source: 'past_review', name: 'Ciclo 2025', at: '2025-12-15', to: '/reviews/history/reviews/1' },
        ],
      },
      {
        key: 'team',
        name: 'Faz o time melhor',
        reason: 'Recebeu feedbacks sobre ensinar e revisar o trabalho de quem está perto.',
        evidence: [
          { source: 'past_feedback', name: null, at: '2026-05-10', to: '/reviews/history/feedbacks/7' },
          { source: 'past_feedback', name: null, at: '2026-03-02', to: '/reviews/history/feedbacks/8' },
        ],
      },
      {
        key: 'growth',
        name: 'Cresce rápido',
        reason: 'Autonomia pedia atenção na experiência e hoje é ponto forte.',
        evidence: [
          {
            source: 'probation',
            name: '90',
            at: '2024-05-01T12:00:00.000Z',
            to: `/people/${lara}?tab=journey`,
          },
          {
            source: 'work',
            name: 'Migra os relatórios para o novo painel',
            at: '2026-11-12T12:00:00.000Z',
            to: 'https://git.example.com/reports/pull/12',
          },
        ],
      },
    ],
  },
  answer: null,
}

export const exampleOf = (personId: string): Standout =>
  personId === lara ? exampleStandout : { enabled: true, tooFewRecords: false, signal: null, answer: null }

export const exampleWaiting = {
  people: [
    {
      personId: lara,
      name: 'Lara Seixas',
      positionTitle: 'Engenheira de Software',
      teamName: 'Engenharia',
      readAt: '2026-12-21T12:00:00.000Z',
    },
  ],
}
