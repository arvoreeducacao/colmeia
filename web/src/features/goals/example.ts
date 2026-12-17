import { fixtureSession } from '../../session/fixture-session.js'
import type { Goal, GoalAlert, GoalDetail, GoalsOverview } from './api.js'

const me = {
  id: fixtureSession.person.id,
  name: fixtureSession.person.name,
  preferredName: fixtureSession.person.preferredName,
}
const helena = { id: 'b5c1e2f0-0000-4000-8000-000000000001', name: 'Helena Prado', preferredName: null }
const rafael = { id: 'b5c1e2f0-0000-4000-8000-000000000002', name: 'Rafael Moura', preferredName: null }
const tania = { id: 'b5c1e2f0-0000-4000-8000-000000000003', name: 'Tânia Lopes', preferredName: null }
const otavio = { id: 'b5c1e2f0-0000-4000-8000-000000000004', name: 'Otávio Reis', preferredName: null }
const bia = { id: 'b5c1e2f0-0000-4000-8000-000000000005', name: 'Bia Campos', preferredName: null }
const ceo = { id: 'b5c1e2f0-0000-4000-8000-000000000006', name: 'Lúcia Andrade', preferredName: null }

const sales = { id: 'c0000000-0000-4000-8000-000000000001', name: 'Vendas' }
const product = { id: 'c0000000-0000-4000-8000-000000000002', name: 'Produto' }
const support = { id: 'c0000000-0000-4000-8000-000000000003', name: 'Atendimento' }
const people = { id: 'c0000000-0000-4000-8000-000000000004', name: 'Gente' }

const cycle = {
  id: 'd0000000-0000-4000-8000-000000000001',
  name: 'Metas do 4º trimestre de 2026',
  startsOn: '2026-10-01',
  endsOn: '2026-12-31',
  updateEveryDays: 14,
  elapsed: 0.84,
}

const base: Omit<Goal, 'id' | 'kind' | 'team' | 'person' | 'owner' | 'title' | 'measure' | 'why'> = {
  status: 'active',
  evidence: [],
  aiWritten: [],
  progress: 0,
  confidence: 'on_track',
  note: null,
  projected: null,
  risk: null,
  nextUpdateOn: '2026-12-29',
  lastUpdateAt: '2026-12-15T13:00:00Z',
  linkedPlan: false,
  developmentPlanId: null,
  canEdit: true,
  canApprove: false,
  canUpdate: false,
  canFinish: true,
}

const goal = (id: number, fields: Partial<Goal> & Pick<Goal, 'title' | 'measure' | 'why'>): Goal => ({
  ...base,
  id: `e0000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
  kind: 'team',
  team: null,
  person: null,
  owner: null,
  ...fields,
})

const goals: Goal[] = [
  goal(1, {
    team: sales,
    owner: rafael,
    title: 'Renovar 90% das redes',
    measure: '90% das redes com contrato renovado até 31/12',
    why: 'Ficou em 72% no ciclo passado.',
    progress: 48,
    confidence: 'at_risk',
    projected: 57,
    risk: 'owner_flagged',
    note: 'Foi de 40% para 48% desde a última atualização. 84% do ciclo já foi, e no ritmo atual chega a cerca de 57% no fim.',
  }),
  goal(2, {
    team: sales,
    owner: rafael,
    title: 'Abrir dez escolas novas',
    measure: 'Dez contratos assinados',
    why: 'O time cresceu e a carteira do Sul abriu.',
    progress: 80,
    projected: 95,
    note: 'Foi de 70% para 80% desde a última atualização. 84% do ciclo já foi, e no ritmo atual chega a cerca de 95% no fim.',
  }),
  goal(3, {
    team: product,
    owner: helena,
    title: 'Lançar o painel novo do professor',
    measure: 'Painel no ar para todas as redes',
    why: 'Era a primeira meta do ano e ficou para este ciclo.',
    progress: 30,
    confidence: 'on_track',
    projected: 36,
    risk: 'behind',
    note: 'Ficou em 30% desde a última atualização. 84% do ciclo já foi, e no ritmo atual chega a cerca de 36% no fim.',
  }),
  goal(4, {
    team: support,
    owner: tania,
    title: 'Responder 95% dos chamados em um dia',
    measure: 'Tempo de primeira resposta no painel do atendimento',
    why: 'Caiu para 81% em setembro.',
    progress: 0,
    confidence: null,
    lastUpdateAt: null,
    nextUpdateOn: '2026-12-18',
    risk: 'silent',
  }),
  goal(5, {
    team: people,
    owner: me,
    title: 'Fechar o ciclo de avaliação até 15/12',
    measure: 'Todas as avaliações assinadas',
    why: 'O ciclo passado atrasou três semanas.',
    progress: 85,
    projected: 100,
    canUpdate: true,
    note: 'Foi de 70% para 85% desde a última atualização. 84% do ciclo já foi, e no ritmo atual chega a cerca de 100% no fim.',
  }),
  goal(6, {
    kind: 'person',
    person: otavio,
    owner: otavio,
    title: 'Conduzir as entrevistas de desligamento sozinho',
    measure: 'Três entrevistas conduzidas com nota da liderança',
    why: '',
    progress: 66,
    linkedPlan: true,
    developmentPlanId: 'f0000000-0000-4000-8000-000000000001',
    projected: 79,
    note: 'Foi de 33% para 66% desde a última atualização. 84% do ciclo já foi, e no ritmo atual chega a cerca de 79% no fim.',
  }),
]

const alerts: GoalAlert[] = [
  {
    id: 'a0000000-0000-4000-8000-000000000001',
    goalId: goals[0]?.id ?? '',
    reason: 'owner_flagged',
    status: 'proposed',
    sent: false,
    message:
      'Oi, Lúcia! A meta "Renovar 90% das redes" pede atenção. A liderança do time marcou a meta como em risco. Está em 48%, e 84% do ciclo já foi. Vale olhar na próxima 1:1 o que travou e se o alvo ou o caminho precisam mudar.',
    createdAt: '2026-12-15T13:05:00Z',
    decidedAt: null,
    leader: ceo,
    owner: rafael,
    title: 'Renovar 90% das redes',
    team: sales,
    why: 'A liderança do time marcou a meta como em risco. Está em 48%, e 84% do ciclo já foi.',
  },
  {
    id: 'a0000000-0000-4000-8000-000000000002',
    goalId: goals[2]?.id ?? '',
    reason: 'behind',
    status: 'proposed',
    sent: false,
    message:
      'Oi, Lúcia! A meta "Lançar o painel novo do professor" pede atenção. Está em 30%, e 84% do ciclo já foi. No ritmo atual, chega a cerca de 36% no fim. Vale olhar na próxima 1:1 o que travou e se o alvo ou o caminho precisam mudar.',
    createdAt: '2026-12-14T11:00:00Z',
    decidedAt: null,
    leader: ceo,
    owner: helena,
    title: 'Lançar o painel novo do professor',
    team: product,
    why: 'Está em 30%, e 84% do ciclo já foi. No ritmo atual, chega a cerca de 36% no fim.',
  },
  {
    id: 'a0000000-0000-4000-8000-000000000003',
    goalId: goals[3]?.id ?? '',
    reason: 'silent',
    status: 'proposed',
    sent: false,
    message:
      'Oi, Bia! A meta "Responder 95% dos chamados em um dia" pede atenção. A liderança do time não atualiza a meta há duas rodadas. Está em 0%, e 84% do ciclo já foi. Vale pedir a atualização e ver se a meta ainda faz sentido.',
    createdAt: '2026-12-13T09:00:00Z',
    decidedAt: null,
    leader: bia,
    owner: tania,
    title: 'Responder 95% dos chamados em um dia',
    team: support,
    why: 'A liderança do time não atualiza a meta há duas rodadas. Está em 0%, e 84% do ciclo já foi.',
  },
]

const approving: Goal[] = [
  goal(11, {
    team: people,
    owner: me,
    status: 'to_approve',
    title: 'Fechar as admissões em até 10 dias',
    measure: 'Média de dias entre a assinatura e o primeiro dia',
    why: 'Ficou em 16 dias no ciclo passado.',
    evidence: [
      { label: 'Meta do ciclo passado · 60%', at: null },
      { label: '1:1 da liderança · 2/12', at: '2026-12-02' },
    ],
    aiWritten: ['title', 'measure', 'why'],
    progress: 0,
    confidence: null,
    lastUpdateAt: null,
    nextUpdateOn: null,
    canApprove: true,
  }),
  goal(12, {
    team: people,
    owner: me,
    status: 'to_approve',
    title: 'Levar o PDI a todo o time de Vendas',
    measure: 'Todo PDI de Vendas aprovado pela liderança',
    why: 'Combinado na 1:1 de novembro com a diretoria.',
    evidence: [{ label: '1:1 da liderança · 18/11', at: '2026-11-18' }],
    aiWritten: ['title', 'measure', 'why'],
    progress: 0,
    confidence: null,
    lastUpdateAt: null,
    nextUpdateOn: null,
    canApprove: true,
  }),
]

const variant = () =>
  typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('example')

export function exampleOverview(): GoalsOverview {
  const reports = [
    otavio,
    { id: 'b5c1e2f0-0000-4000-8000-000000000007', name: 'Júlia Neves', preferredName: null },
  ]
  if (variant() === 'proposal')
    return {
      cycle: null,
      proposal: {
        name: 'Metas do 1º trimestre de 2027',
        startsOn: '2027-01-01',
        endsOn: '2027-03-31',
        updateEveryDays: 14,
        teams: 9,
        previousCycle: { id: cycle.id, name: cycle.name },
      },
      canManage: true,
      goals: [],
      alerts: [],
      reports,
    }
  if (variant() === 'approve')
    return {
      cycle: {
        ...cycle,
        name: 'Metas do 1º trimestre de 2027',
        startsOn: '2027-01-01',
        endsOn: '2027-03-31',
        elapsed: 0,
      },
      proposal: null,
      canManage: true,
      goals: approving,
      alerts: [],
      reports,
    }
  return { cycle, proposal: null, canManage: true, goals, alerts, reports }
}

export function exampleGoal(id: string): GoalDetail {
  const found = [...goals, ...approving].find((candidate) => candidate.id === id) ?? (goals[4] as Goal)
  return {
    ...found,
    cycle,
    updates: [
      {
        id: 'u1',
        author: found.owner,
        progress: found.progress,
        confidence: found.confidence ?? 'on_track',
        comment: 'Faltam as avaliações de dois times.',
        createdAt: '2026-12-15T13:00:00Z',
      },
      {
        id: 'u2',
        author: found.owner,
        progress: Math.max(0, found.progress - 15),
        confidence: 'on_track',
        comment: '',
        createdAt: '2026-12-01T12:00:00Z',
      },
    ],
  }
}
