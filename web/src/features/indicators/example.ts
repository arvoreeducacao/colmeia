import type { Finding, Insights } from './api.js'

const findings: Finding[] = [
  {
    id: 'exits_up:example-sales',
    kind: 'exits_up',
    params: { team: 'Novos Negócios', exits: 3, before: 1, days: 90 },
    action: { kind: 'nudge_leader', leader: { id: 'example-leader-1', name: 'Lívia Moraes' } },
    status: 'proposed',
    decidedBy: null,
    decidedAt: null,
    sent: null,
    message:
      'Oi! O time de Gente notou 3 saídas no Novos Negócios nos últimos 90 dias, mais que no período anterior. Podemos marcar 30 minutos para entender o que está acontecendo?',
  },
  {
    id: 'opening_stuck:example-opening:leader',
    kind: 'opening_stuck',
    params: { opening: 'SDR Júnior', stage: 'Conversa com líder', count: 4, days: 7 },
    action: { kind: 'nudge_leader', leader: { id: 'example-leader-2', name: 'Diego Farias' } },
    status: 'proposed',
    decidedBy: null,
    decidedAt: null,
    sent: null,
    message:
      'Oi! 4 candidaturas da vaga SDR Júnior estão paradas em Conversa com líder há mais de 7 dias. Consegue dar um retorno a elas nesta semana?',
  },
  {
    id: 'leaders_late',
    kind: 'leaders_late',
    params: { leaders: 5, people: 9, days: 30 },
    action: null,
    status: 'informed',
    decidedBy: null,
    decidedAt: null,
    sent: null,
    message: null,
  },
]

export function exampleInsights(): Insights {
  return {
    indicators: {
      asOf: '2026-12-17',
      windowDays: 90,
      headcount: {
        now: 152,
        before: 147,
        teams: [
          { id: 't1', name: 'Novos Negócios', now: 38, before: 36 },
          { id: 't2', name: 'Tecnologia', now: 31, before: 30 },
          { id: 't3', name: 'Implementação', now: 27, before: 24 },
          { id: 't4', name: 'Institucional · Operação', now: 22, before: 22 },
          { id: 't5', name: 'Institucional · Corporativo', now: 19, before: 20 },
        ],
      },
      movement: {
        admissions: 14,
        exits: 9,
        previousExits: 6,
        exitTypes: { voluntary: 5, involuntary: 4, unknown: 0 },
        teams: [
          { id: 't1', name: 'Novos Negócios', admissions: 5, exits: 3, previousExits: 1 },
          { id: 't2', name: 'Tecnologia', admissions: 2, exits: 1, previousExits: 2 },
          { id: 't3', name: 'Implementação', admissions: 4, exits: 1, previousExits: 0 },
          { id: 't4', name: 'Institucional · Operação', admissions: 1, exits: 1, previousExits: 1 },
          { id: 't5', name: 'Institucional · Corporativo', admissions: 2, exits: 3, previousExits: 2 },
        ],
      },
      tenure: { medianMonths: 26.5, underOneYear: 41, oneToThreeYears: 63, overThreeYears: 48 },
      recruiting: {
        openings: [
          {
            id: 'example-opening',
            title: 'SDR Júnior',
            team: 'Novos Negócios',
            applications: 86,
            active: 23,
            hired: 1,
            medianDaysToHire: 24,
            stages: [
              {
                key: 'screening',
                name: 'Triagem IA',
                owner: 'agent',
                reached: 86,
                now: 9,
                medianDays: 1,
                stuck: 0,
              },
              {
                key: 'trial',
                name: 'Prova de IA',
                owner: 'agent',
                reached: 31,
                now: 6,
                medianDays: 3,
                stuck: 1,
              },
              {
                key: 'leader',
                name: 'Conversa com líder',
                owner: 'leader',
                reached: 12,
                now: 7,
                medianDays: 9,
                stuck: 4,
              },
              {
                key: 'offer',
                name: 'Proposta',
                owner: 'people_team',
                reached: 2,
                now: 1,
                medianDays: 4,
                stuck: 0,
              },
            ],
          },
        ],
        pace: {
          since: '2022-02-02T12:00:00.000Z',
          openings: 87,
          medianDays: 33,
          minimum: 5,
          cuts: [
            {
              key: 'area',
              groups: [
                { name: 'Tecnologia', openings: 11, medianDays: 52 },
                { name: 'Gente', openings: 6, medianDays: 44.4 },
                { name: 'Implementação', openings: 9, medianDays: 38 },
                { name: 'Novos Negócios', openings: 24, medianDays: 31 },
                { name: 'Setor Público', openings: 18, medianDays: 29 },
                { name: 'Finanças', openings: 13, medianDays: 21 },
                { name: 'Administrativo', openings: 3, medianDays: null },
                { name: 'CX', openings: 2, medianDays: null },
                { name: 'Marketing', openings: 1, medianDays: null },
              ],
            },
            {
              key: 'seniority',
              groups: [
                { name: 'Analista Sênior', openings: 21, medianDays: 45 },
                { name: 'Analista Pleno', openings: 26, medianDays: 34 },
                { name: 'Analista Júnior', openings: 29, medianDays: 30 },
                { name: 'Estagiário(a)', openings: 9, medianDays: 22 },
                { name: 'Gerente', openings: 2, medianDays: null },
              ],
            },
            {
              key: 'workplace',
              groups: [
                { name: 'hybrid', openings: 40, medianDays: 36 },
                { name: 'remote', openings: 30, medianDays: 32 },
                { name: 'on-site', openings: 17, medianDays: 24 },
              ],
            },
          ],
          slowest: [
            {
              id: '1',
              title: 'Tech Lead de Plataforma',
              area: 'Tecnologia',
              closedAt: '2023-03-14T12:00:00.000Z',
              days: 128.4,
              paused: true,
            },
            {
              id: '2',
              title: 'Gerente de Contas',
              area: 'Novos Negócios',
              closedAt: '2024-08-02T12:00:00.000Z',
              days: 97,
              paused: false,
            },
            {
              id: '3',
              title: 'Analista de Dados Sênior',
              area: 'Tecnologia',
              closedAt: '2026-05-20T12:00:00.000Z',
              days: 90,
              paused: false,
            },
          ],
          reply: { applications: 1240, medianDays: 15, slowDays: 40.1 },
        },
      },
      leadership: { leaders: 31, leadersLate: 5, peopleLate: 9, limitDays: 30 },
      climate: {
        latest: { id: 's1', name: 'Pulso de carga de trabalho', status: 'open', invited: 48, answered: 31 },
      },
      vacations: { due: 43, soon: 7, unscheduled: 19 },
    },
    note: { id: 'example-note', week: '2026-12-14', createdAt: '2026-12-14T12:00:00.000Z', findings },
  }
}

export function exampleDecision(id: string, move: 'approve' | 'dismiss' | 'undo', message?: string): Finding {
  const finding = findings.find((item) => item.id === id) ?? (findings[0] as Finding)
  if (move === 'undo') return finding
  return {
    ...finding,
    status: move === 'approve' ? 'approved' : 'dismissed',
    decidedBy: 'example',
    decidedAt: new Date().toISOString(),
    sent: move === 'approve',
    message: move === 'approve' ? (message ?? finding.message) : finding.message,
  }
}
