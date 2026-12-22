import type { Comparison } from './comparison-api.js'

export const comparisonExample: Comparison = {
  hiring: {
    applicationId: 'app-example',
    openingId: 'opening-example',
    openingTitle: 'Engenharia de Software',
    screening: { score: 8.1, summary: 'Boa base técnica.', criteria: [] },
    trials: [
      {
        kind: 'coding',
        stage: 'Prova de código',
        score: 8.6,
        summary: 'Resolveu com testes.',
        criteria: [],
        at: '2024-01-10T15:00:00.000Z',
      },
    ],
    interviews: [
      {
        id: 'interview-example',
        stage: 'Entrevista técnica',
        at: '2024-01-15T15:00:00.000Z',
        met: 5,
        total: 6,
        suggestion: 'advance',
        strengths: ['Explicou as escolhas do projeto com clareza', 'Testa antes de entregar'],
        toWatch: ['Pouca experiência com sistemas de grande uso'],
      },
    ],
  },
  probation: {
    id: 'probation-example',
    status: 'confirmed',
    startDate: '2024-02-01',
    day: 90,
    readAt: '2024-04-26T12:00:00.000Z',
    decision: 'continue',
    reading: {
      rows: [
        { topic: 'Entrega', atHiring: '8,6 na prova', today: 'Fecha as tarefas no prazo', signal: 'ok' },
        {
          topic: 'Uso em escala',
          atHiring: null,
          today: 'Pede ajuda nas consultas pesadas',
          signal: 'watch',
        },
      ],
      risk: false,
      riskReason: null,
      suggestion: null,
      summary: 'Começo firme.',
    },
  },
  performance: {
    cycle: 'Meio de ano de 2026',
    cycleId: 'cycle-example',
    signedAt: '2026-06-30T12:00:00.000Z',
    performance: 'above',
    culture: 'meets',
    strongest: 'Assumiu a migração do acervo e ensinou o time a manter.',
    toDevelop: 'Dividir decisões técnicas mais cedo com a liderança.',
  },
}
