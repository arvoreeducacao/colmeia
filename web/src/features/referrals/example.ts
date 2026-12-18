import type { MyReferrals, Referral, ReferralFunnel } from './api.js'

const day = (date: string) => `${date}T13:00:00.000Z`

export function exampleReferrals(): MyReferrals {
  return {
    referrals: [
      {
        id: 'r-ana',
        name: 'Ana Ribeiro',
        openingId: 'o-cs',
        openingTitle: 'Analista de Customer Success',
        teamName: 'Sucesso do Cliente',
        invitedAt: day('2026-12-09'),
        linkSentAt: day('2026-12-09'),
        state: 'active',
        stage: 'Dinâmica com Gente',
        step: 4,
        steps: 6,
        at: day('2026-12-18'),
        feedbackSent: false,
      },
      {
        id: 'r-diego',
        name: 'Diego Martins',
        openingId: 'o-support',
        openingTitle: 'Pessoa de Suporte Bilíngue',
        teamName: 'Sucesso do Cliente',
        invitedAt: day('2026-12-16'),
        linkSentAt: day('2026-12-16'),
        state: 'invited',
        stage: null,
        step: 0,
        steps: 6,
        at: null,
        feedbackSent: false,
      },
      {
        id: 'r-luiza',
        name: 'Luiza Prado',
        openingId: 'o-onboarding',
        openingTitle: 'Analista de Implantação',
        teamName: 'Sucesso do Cliente',
        invitedAt: day('2026-10-02'),
        linkSentAt: day('2026-10-02'),
        state: 'hired',
        stage: 'Proposta',
        step: 6,
        steps: 6,
        at: day('2026-11-04'),
        feedbackSent: false,
      },
      {
        id: 'r-renato',
        name: 'Renato Alves',
        openingId: 'o-sdr',
        openingTitle: 'SDR Júnior',
        teamName: 'Novos Negócios',
        invitedAt: day('2026-11-12'),
        linkSentAt: day('2026-11-12'),
        state: 'stopped',
        stage: 'Prova de IA',
        step: 2,
        steps: 6,
        at: day('2026-11-20'),
        feedbackSent: true,
      },
    ],
    openings: [
      { id: 'o-cs', title: 'Analista de Customer Success', teamName: 'Sucesso do Cliente' },
      { id: 'o-support', title: 'Pessoa de Suporte Bilíngue', teamName: 'Sucesso do Cliente' },
      { id: 'o-eng', title: 'Engenheira de Software Pleno', teamName: 'Engenharia' },
      { id: 'o-sdr', title: 'SDR Júnior', teamName: 'Novos Negócios' },
    ],
  }
}

export function exampleReferral(body: unknown): Referral {
  const input = body as { openingId?: string; name?: string }
  const opening = exampleReferrals().openings.find((item) => item.id === input.openingId)
  const now = new Date().toISOString()
  return {
    id: `r-${Date.now()}`,
    name: input.name ?? 'Pessoa indicada',
    openingId: opening?.id ?? 'o-cs',
    openingTitle: opening?.title ?? 'Analista de Customer Success',
    teamName: opening?.teamName ?? null,
    invitedAt: now,
    linkSentAt: now,
    state: 'invited',
    stage: null,
    step: 0,
    steps: 6,
    at: null,
    feedbackSent: false,
  }
}

export function exampleFunnel(): ReferralFunnel {
  return [
    {
      openingId: 'o-cs',
      title: 'Analista de Customer Success',
      teamName: 'Sucesso do Cliente',
      referrals: 8,
      applied: 7,
      passedScreening: 4,
      reachedInterview: 2,
      hired: 1,
    },
    {
      openingId: 'o-eng',
      title: 'Engenheira de Software Pleno',
      teamName: 'Engenharia',
      referrals: 6,
      applied: 4,
      passedScreening: 3,
      reachedInterview: 1,
      hired: 0,
    },
    {
      openingId: 'o-sdr',
      title: 'SDR Júnior',
      teamName: 'Novos Negócios',
      referrals: 5,
      applied: 4,
      passedScreening: 1,
      reachedInterview: 0,
      hired: 0,
    },
  ]
}
