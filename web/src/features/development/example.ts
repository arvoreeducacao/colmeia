import type { Plan, PlanSummary } from './api.js'

const brief = (id: string, name: string) => ({ id, name, preferredName: null })

const people = {
  bruna: { ...brief('p-bruna', 'Bruna Teixeira'), positionTitle: 'Executiva de contas', teamName: 'Vendas' },
  caio: { ...brief('p-caio', 'Caio Nogueira'), positionTitle: 'SDR', teamName: 'Vendas' },
  helena: { ...brief('p-helena', 'Helena Duarte'), positionTitle: 'Analista de dados', teamName: 'Dados' },
  igor: { ...brief('p-igor', 'Igor Matos'), positionTitle: 'Consultor pedagógico', teamName: 'Implantação' },
  julia: { ...brief('p-julia', 'Júlia Prado'), positionTitle: 'Designer de produto', teamName: 'Produto' },
}

const marcos = brief('p-marcos', 'Marcos Lima')
const renata = brief('p-renata', 'Renata Alves')
const otavio = brief('p-otavio', 'Otávio Reis')

const summary = (overrides: Partial<PlanSummary> & Pick<PlanSummary, 'id' | 'person'>): PlanSummary => ({
  leader: marcos,
  source: 'review',
  status: 'active',
  actionsTotal: 4,
  actionsDone: 1,
  nextDueOn: '2027-02-20',
  nextCheckInOn: '2027-02-04',
  lastCheckInAt: null,
  draftedAt: '2026-12-20T12:00:00Z',
  approvedAt: '2026-12-22T12:00:00Z',
  closedAt: null,
  stalled: null,
  ...overrides,
})

export function exampleCandidates() {
  return [
    { ...brief('p-lara', 'Lara Mendes'), positionTitle: 'SDR', teamName: 'Vendas' },
    { ...brief('p-tiago', 'Tiago Rocha'), positionTitle: 'Analista de dados', teamName: 'Dados' },
  ]
}

export function examplePlans(): PlanSummary[] {
  return [
    summary({
      id: 'plan-bruna',
      person: people.bruna,
      status: 'to_approve',
      actionsDone: 0,
      approvedAt: null,
      nextCheckInOn: null,
      nextDueOn: '2027-01-25',
    }),
    summary({ id: 'plan-caio', person: people.caio, nextDueOn: '2026-12-10', stalled: 'overdue' }),
    summary({
      id: 'plan-helena',
      person: people.helena,
      leader: renata,
      status: 'to_approve',
      actionsDone: 0,
      approvedAt: null,
      draftedAt: '2026-11-20T12:00:00Z',
      stalled: 'waiting_leader',
    }),
    summary({ id: 'plan-igor', person: people.igor, leader: otavio, source: 'request' }),
    summary({
      id: 'plan-julia',
      person: people.julia,
      leader: renata,
      status: 'drafting',
      actionsTotal: 0,
      actionsDone: 0,
      nextDueOn: null,
      nextCheckInOn: null,
      approvedAt: null,
      draftedAt: null,
    }),
  ]
}

export function examplePlan(id: string): Plan {
  const base = examplePlans().find((plan) => plan.id === id) ?? examplePlans()[0]
  const toApprove = base?.status === 'to_approve'
  return {
    ...(base as PlanSummary),
    content: {
      goals: [
        {
          key: 'goal_1',
          title: 'Negociar valor sem dar desconto cedo',
          why: 'Nas reuniões de resultado do segundo semestre, o desconto apareceu antes de a rede ver o valor. Já contorna bem o preço quando prepara a conversa.',
          evidence: [
            { label: 'Reunião de resultado · 14/10', at: '2026-10-14' },
            { label: 'Feedback · 2/9', at: '2026-09-02' },
          ],
          actions: [
            {
              key: 'action_1_1',
              kind: 'track',
              title: 'Fazer a trilha de negociação consultiva',
              detail: '',
              dueOn: '2027-01-25',
              trackId: 'negotiation',
              mentorId: null,
              doneAt: null,
              trackTitle: 'Negociação consultiva',
              mentor: null,
            },
            {
              key: 'action_1_2',
              kind: 'mentoring',
              title: 'Duas sessões de preparação de proposta',
              detail: 'Levar duas propostas reais e ensaiar a conversa de valor.',
              dueOn: '2027-02-15',
              trackId: null,
              mentorId: 'p-paula',
              doneAt: null,
              trackTitle: null,
              mentor: brief('p-paula', 'Paula Rocha'),
            },
          ],
        },
        {
          key: 'goal_2',
          title: 'Conduzir a reunião de resultado do time',
          why: 'O cargo pede levar a carteira para o time. Pediu para assumir a carteira de redes.',
          evidence: [{ label: 'Nota de Gente · 1/9', at: '2026-09-01' }],
          actions: [
            {
              key: 'action_2_1',
              kind: 'project',
              title: 'Conduzir a reunião de resultado de março',
              detail: 'Preparar os números da carteira e a pauta com a liderança uma semana antes.',
              dueOn: '2027-03-20',
              trackId: null,
              mentorId: null,
              doneAt: null,
              trackTitle: null,
              mentor: null,
            },
            {
              key: 'action_2_2',
              kind: 'practice',
              title: 'Fechar cada reunião com dono e prazo',
              detail: '',
              dueOn: '2027-02-28',
              trackId: null,
              mentorId: null,
              doneAt: toApprove ? null : '2027-01-20T12:00:00Z',
              trackTitle: null,
              mentor: null,
            },
          ],
        },
      ],
    },
    aiWritten: toApprove
      ? [
          'goal_1.title',
          'goal_1.why',
          'action_1_1.title',
          'action_1_2.title',
          'goal_2.title',
          'goal_2.why',
          'action_2_1.title',
          'action_2_2.title',
        ]
      : [],
    mentorSuggestion: toApprove
      ? {
          person: brief('p-paula', 'Paula Rocha'),
          reason: 'Fecha as maiores redes do time sem desconto e já mentorou duas pessoas.',
        }
      : null,
    approvedBy: toApprove ? null : (base?.leader ?? marcos),
    canEdit: base?.status === 'to_approve' || base?.status === 'active',
    canApprove: toApprove,
    canMarkActions: base?.status === 'active',
    canClose: base?.status === 'to_approve' || base?.status === 'active',
  }
}

export function exampleMine(): Plan[] {
  return [
    { ...examplePlan('plan-igor'), canEdit: false, canClose: false, mentorSuggestion: null, aiWritten: [] },
  ]
}
