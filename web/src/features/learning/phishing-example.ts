import type { PhishingBoard } from './phishing-api.js'

export const phishingExample: PhishingBoard = {
  sending: { enabled: false, provider: 'log', testOnly: false },
  scenarios: [
    {
      key: 'billing-overdue',
      label: 'Boleto em aberto',
      difficulty: 1,
      fromAddress: 'financeiro@example-pagamentos.net',
      ready: true,
    },
    {
      key: 'document-to-sign',
      label: 'Documento para assinar',
      difficulty: 1,
      fromAddress: 'no-reply@example-assinaturas.net',
      ready: true,
    },
    {
      key: 'account-password-expiring',
      label: 'Senha expirando',
      difficulty: 2,
      fromAddress: 'suporte@example-conta.net',
      ready: true,
    },
    {
      key: 'delivery-pending',
      label: 'Entrega retida',
      difficulty: 2,
      fromAddress: 'rastreio@example-entregas.net',
      ready: false,
    },
    {
      key: 'meeting-invite',
      label: 'Convite de reunião falso',
      difficulty: 3,
      fromAddress: 'convites@example-reuniao.net',
      ready: false,
    },
  ],
  campaigns: [
    {
      id: 'campaign-2',
      name: 'Piloto de janeiro',
      scenarioKeys: ['billing-overdue', 'document-to-sign'],
      audience: { kind: 'everyone' },
      windowDays: 10,
      status: 'draft',
      createdAt: '2026-12-15T13:00:00.000Z',
      startedAt: null,
      funnel: { planned: 0, sent: 0, clicked: 0, submitted: 0, reported: 0 },
      nextSendAt: null,
    },
    {
      id: 'campaign-1',
      name: 'Dezembro',
      scenarioKeys: ['billing-overdue', 'account-password-expiring'],
      audience: { kind: 'everyone' },
      windowDays: 20,
      status: 'running',
      createdAt: '2026-12-01T13:00:00.000Z',
      startedAt: '2026-12-01T13:05:00.000Z',
      funnel: { planned: 42, sent: 30, clicked: 9, submitted: 3, reported: 14 },
      nextSendAt: '2026-12-16T14:20:00.000Z',
    },
  ],
}
