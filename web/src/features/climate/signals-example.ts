import type { ClimateSignals, GroupMove, GroupReading } from './signals-api.js'

const groups: GroupReading[] = [
  {
    id: '7d1c0f3e-0000-4000-8000-000000000001',
    key: 't-sales',
    teamName: 'Vendas',
    people: 9,
    direction: 'worse',
    signals: [
      { source: 'checkin', topic: 'Carga de trabalho', current: 2.7, previous: 3.6, answers: 8 },
      { source: 'checkin', topic: 'Bem-estar', current: 3.2, previous: 3.5, answers: 8 },
      { source: 'survey', topic: 'Clima do 2º semestre', current: 3.4, previous: 3.9, answers: 9 },
      { source: 'conversations', topic: 'Conversas', current: 2.6, previous: 3.5, answers: 8 },
      { source: 'slack', topic: 'Slack', current: 2.8, previous: 3.4, answers: 7 },
    ],
    themes: ['Prioridades confusas', 'Pouco tempo para preparar visitas'],
    summary:
      'A carga de trabalho caiu de 3,6 para 2,7, o clima das reuniões caiu de 3,5 para 2,6, e a pesquisa já mostrava o time abaixo da empresa.',
    action: 'Gente conversa com a liderança nesta semana sobre prioridades e o que pode sair da fila.',
    leader: { id: 'p-icaro', name: 'Ícaro Nogueira' },
    message:
      'Oi, Ícaro! Os sinais de carga de trabalho do time caíram nas últimas três semanas. Quer conversar com Gente nesta semana sobre prioridades e o que pode esperar?',
    status: 'proposed',
    decidedBy: null,
    decidedAt: null,
    sent: null,
  },
  {
    id: '7d1c0f3e-0000-4000-8000-000000000002',
    key: 't-care',
    teamName: 'Atendimento',
    people: 12,
    direction: 'better',
    signals: [
      { source: 'checkin', topic: 'Bem-estar', current: 4.1, previous: 3.5, answers: 11 },
      { source: 'checkin', topic: 'Carga de trabalho', current: 3.8, previous: 3.4, answers: 11 },
      { source: 'conversations', topic: 'Conversas', current: 4, previous: 3.6, answers: 10 },
    ],
    themes: ['Escala nova de plantão'],
    summary: 'O bem-estar subiu de 3,5 para 4,1 depois da escala nova de plantão.',
    action: 'Gente conta à liderança o que melhorou, para manter a escala.',
    leader: { id: 'p-davi', name: 'Davi Rocha' },
    message: null,
    status: 'informed',
    decidedBy: null,
    decidedAt: null,
    sent: null,
  },
  {
    id: '7d1c0f3e-0000-4000-8000-000000000003',
    key: 'company',
    teamName: null,
    people: 64,
    direction: 'steady',
    signals: [
      { source: 'checkin', topic: 'Bem-estar', current: 3.7, previous: 3.6, answers: 58 },
      { source: 'checkin', topic: 'Carga de trabalho', current: 3.3, previous: 3.4, answers: 58 },
      { source: 'slack', topic: 'Slack', current: 3.6, previous: 3.5, answers: 31 },
    ],
    themes: [],
    summary: 'A empresa toda ficou estável nas últimas semanas.',
    action: 'Nenhuma ação nesta semana; a IA acompanha a próxima leitura.',
    leader: null,
    message: null,
    status: 'informed',
    decidedBy: null,
    decidedAt: null,
    sent: null,
  },
  {
    id: '7d1c0f3e-0000-4000-8000-000000000004',
    key: 't-care-weekend',
    teamName: 'Atendimento',
    people: 6,
    direction: 'steady',
    signals: [
      { source: 'conversations', topic: 'Conversas', current: 3.1, previous: 3.0, answers: 6 },
      { source: 'slack', topic: 'Slack', current: 2.6, previous: null, answers: 6 },
    ],
    themes: ['Fila de chamados'],
    summary: 'O time ficou estável nas reuniões, e no Slack a fila de chamados aparece como ponto de atenção.',
    action: 'Gente pergunta à liderança se a fila precisa de reforço nesta semana.',
    leader: { id: 'p-lia', name: 'Lia Prado' },
    message: null,
    status: 'informed',
    decidedBy: null,
    decidedAt: null,
    sent: null,
  },
]

export const exampleSignals = (): ClimateSignals => ({
  enabled: true,
  sources: [
    { source: 'survey', connected: true },
    { source: 'checkin', connected: true },
    { source: 'conversations', connected: true },
    { source: 'slack', connected: true },
  ],
  reading: { id: 'r-1', week: '2027-03-01', groups },
})

export function exampleDecision(id: string, move: GroupMove, message?: string): GroupReading {
  const group = groups.find((item) => item.id === id) ?? (groups[0] as GroupReading)
  if (move === 'undo') return { ...group, status: 'proposed', decidedAt: null, decidedBy: null, sent: null }
  return {
    ...group,
    status: move === 'approve' ? 'approved' : 'dismissed',
    decidedBy: 'p-lia',
    decidedAt: new Date().toISOString(),
    message: move === 'approve' ? (message ?? group.message) : group.message,
    sent: move === 'approve' ? true : null,
  }
}
