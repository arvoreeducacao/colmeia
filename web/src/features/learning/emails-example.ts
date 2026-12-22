import { defaultEmailPlan, type EmailBoard, type TrackSettings } from './emails-api.js'

export const emailBoardExample: EmailBoard = {
  sending: { enabled: false, provider: 'log', testOnly: false, plainReady: false },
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
  teams: [
    { id: 'team-support', name: 'Atendimento' },
    { id: 'team-people', name: 'Gente e DP' },
    { id: 'team-sales', name: 'Vendas' },
  ],
  positions: [
    { id: 'position-analyst', title: 'Analista' },
    { id: 'position-sdr', title: 'SDR' },
  ],
  people: [
    { id: 'person-ana', name: 'Ana Prado' },
    { id: 'person-bruno', name: 'Bruno Tavares' },
  ],
  securityTrained: 18,
}

export const settingsExample: TrackSettings = {
  id: 'piloto-de-janeiro',
  title: 'Piloto de janeiro',
  type: 'development',
  required: false,
  dueOn: null,
  audience: { kind: 'teams', teamIds: ['team-sales', 'team-support'] },
  emailPlan: { ...defaultEmailPlan, gapDays: 14 },
  hasLessons: false,
  locked: false,
  units: [
    {
      id: 'emails',
      title: 'E-mails',
      steps: [
        {
          id: 'bait-1',
          kind: 'email',
          title: 'Isca 1',
          email: { type: 'bait', scenarioKeys: ['billing-overdue', 'document-to-sign'] },
        },
        {
          id: 'email-2',
          kind: 'email',
          title: 'Lembrete',
          email: {
            type: 'plain',
            subject: 'Como reconhecer uma isca',
            body: [
              'Antes de clicar, confira o endereço de quem mandou.',
              'Na dúvida, pergunte ao time de segurança.',
            ],
          },
        },
      ],
    },
  ],
}

export const lessonSettingsExample: TrackSettings = {
  id: 'security',
  title: 'Segurança',
  type: 'development',
  required: true,
  dueOn: null,
  audience: { kind: 'everyone' },
  emailPlan: defaultEmailPlan,
  hasLessons: true,
  locked: true,
  units: [
    {
      id: 'email',
      title: 'E-mail que morde',
      steps: [
        {
          kind: 'lesson',
          id: 'email-sender',
          title: 'Quem mandou de verdade',
          lessonKind: 'judge',
          cases: 5,
        },
        { kind: 'lesson', id: 'email-urgency', title: 'Pressa é pista', lessonKind: 'choice', cases: 5 },
        {
          id: 'bait-1',
          kind: 'email',
          title: 'Isca depois do e-mail',
          email: { type: 'bait', scenarioKeys: ['billing-overdue'] },
        },
      ],
    },
  ],
}
