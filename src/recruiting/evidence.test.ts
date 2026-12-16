import { describe, expect, it } from 'vitest'
import type { CodingSession } from './coding/store.js'
import { createRecruitingEvidence } from './evidence.js'
import type { RecruitingStore } from './store.js'
import type { Application, Opening, Trial } from './types.js'

const application = {
  id: 'app-1',
  openingId: 'opening-1',
  status: 'hired',
  screening: {
    profile: { passed: true, reasons: ['Experiência com vendas'] },
    assessment: { score: 8.2, criteria: [{ criterion: 'Argumentação', met: true, note: 'Bem construída.' }] },
    summary: 'Boa leitura do cliente.',
    suggestedQuestions: [],
    candidateFeedback: 'Obrigado.',
  },
} as unknown as Application

const trial = (input: Partial<Trial>): Trial =>
  ({
    id: 'trial',
    applicationId: 'app-1',
    stage: 'call',
    kind: 'sales_call',
    status: 'done',
    score: null,
    result: null,
    completedAt: null,
    ...input,
  }) as Trial

const store = (found: Application | undefined, trials: Trial[]) =>
  ({
    getApplication: async () => found,
    getOpening: async () => ({ id: 'opening-1', title: 'SDR', peoplePartnerId: 'partner-1' }) as Opening,
    listTrials: async () => trials,
  }) as unknown as RecruitingStore

describe('hiring evidence', () => {
  it('brings the screening, the finished trials and the graded coding session of a hire', async () => {
    const evidence = createRecruitingEvidence({
      store: store(application, [
        trial({
          id: 'call',
          score: 8.7,
          result: {
            summary: 'Ligação segura.',
            durationSeconds: 300,
            criteria: [{ label: 'Abertura', score: 9 }],
            checks: [],
          },
          completedAt: '2026-12-01T12:00:00.000Z',
        }),
        trial({ id: 'expired', status: 'expired' }),
        trial({ id: 'code', kind: 'coding', stage: 'code', status: 'invited' }),
      ]),
      coding: {
        sessionsOfTrial: async (trialId) =>
          trialId === 'code'
            ? ([
                { status: 'failed', evaluation: null, score: null, finishedAt: null },
                {
                  status: 'done',
                  score: 7.5,
                  finishedAt: '2026-12-02T12:00:00.000Z',
                  evaluation: {
                    summary: 'Resolveu com testes.',
                    criteria: [{ label: 'Testes', score: 8, comment: 'Cobertura boa.' }],
                    strengths: [],
                    concerns: [],
                    aiScore: 7,
                    checksScore: 8,
                  },
                },
              ] as unknown as CodingSession[])
            : [],
      },
    })
    expect(await evidence.ofApplication('app-1')).toEqual({
      applicationId: 'app-1',
      openingTitle: 'SDR',
      screening: {
        score: 8.2,
        summary: 'Boa leitura do cliente.',
        criteria: [{ criterion: 'Argumentação', met: true, note: 'Bem construída.' }],
      },
      trials: [
        {
          kind: 'sales_call',
          stage: 'call',
          score: 8.7,
          summary: 'Ligação segura.',
          criteria: [{ label: 'Abertura', score: 9 }],
          at: '2026-12-01T12:00:00.000Z',
        },
        {
          kind: 'coding',
          stage: 'code',
          score: 7.5,
          summary: 'Resolveu com testes.',
          criteria: [{ label: 'Testes', score: 8 }],
          at: '2026-12-02T12:00:00.000Z',
        },
      ],
    })
    expect(await evidence.partnerOf('app-1')).toBe('partner-1')
  })

  it('brings nothing for an application that was not hired', async () => {
    const evidence = createRecruitingEvidence({
      store: store({ ...application, status: 'active' }, []),
      coding: { sessionsOfTrial: async () => [] },
    })
    expect(await evidence.ofApplication('app-1')).toBeUndefined()
    expect(await evidence.partnerOf('app-1')).toBeNull()
  })
})
