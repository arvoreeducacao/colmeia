import { addDays, type FlowStepDefinition, stepDates, waitingSteps } from '../../../../src/flows/model.js'
import { exampleOrg, examplePeopleIds, exampleTeamIds } from '../../../../src/org/fixtures.js'
import { firstOfNextMonth } from '../../../../src/promotion/model.js'
import { promotionStarter } from '../../../../src/promotion/starters.js'
import type { AdmissionRequest, OpenRequest, RequestView, StepView } from '../admission/api.js'
import type { PayView, PromotionData, PromotionDetails } from './api.js'

export const examplePromotionIds = {
  proposal: '00000000-0000-4000-8000-ffff00000001',
  leadership: '00000000-0000-4000-8000-ffff00000002',
  pay: '00000000-0000-4000-8000-ffff00000003',
  asked: '00000000-0000-4000-8000-ffff00000004',
  told: '00000000-0000-4000-8000-ffff00000005',
  team: '00000000-0000-4000-8000-ffff00000006',
}

type Example = {
  person: string
  by: string
  leadership: string
  status: AdmissionRequest['status']
  steps: Record<string, StepView['status']>
  anchor: string | null
  assignee?: string
  levels?: [string, string]
  details: Partial<PromotionDetails>
}

const today = () => new Date().toISOString().slice(0, 10)
const person = (key: string) => {
  const found = exampleOrg.people.find((item) => item.id === examplePeopleIds[key])
  if (!found) throw new Error(`the example has no ${key}`)
  return found
}
const ref = (key: string) => ({ id: person(key).id, name: person(key).name })
const position = (key: string) =>
  exampleOrg.positions.find((item) => item.id === person(key).positionId)?.title ?? null
const team = (key: string) => exampleOrg.teams.find((item) => item.id === person(key).teamId)?.name ?? null

const senior = '00000000-0000-4000-8000-ffffaaaa0001'

const examples = (): Record<string, Example> => {
  const next = firstOfNextMonth(today())
  return {
    [examplePromotionIds.proposal]: {
      person: 'diego',
      by: 'livia',
      leadership: 'jorge',
      status: 'running',
      steps: { proposal: 'awaiting_approval' },
      anchor: null,
      details: {
        ask: {
          by: ref('livia'),
          at: `${addDays(today(), -1)}T13:02:00Z`,
          source: 'slack',
          text: 'Quero promover o Diego a SDR Pleno no começo do mês que vem, com aumento. Bateu a meta em 10 dos 12 meses e ajudou três pessoas novas na chegada.',
        },
        effectiveDate: next,
        payChange: true,
        summary:
          'Diego bateu a meta em 10 dos 12 meses e ajudou três pessoas novas a chegar ao ritmo do time. Está no cargo atual desde que entrou.',
        history: [
          { date: addDays(today(), -120), text: 'Concluiu a trilha Conversa com escolas' },
          { date: person('diego').startDate ?? today(), text: 'Contratação como SDR' },
        ],
        canCorrect: true,
      },
    },
    [examplePromotionIds.leadership]: {
      person: 'lara',
      by: 'igor',
      leadership: 'henrique',
      levels: ['Pleno', 'Sênior'],
      status: 'running',
      steps: { proposal: 'done', leadership: 'awaiting_approval' },
      anchor: next,
      details: {
        ask: {
          by: ref('igor'),
          at: `${addDays(today(), -3)}T18:40:00Z`,
          source: 'web',
          text: 'Lara já conduz as entregas do time há seis meses. Proposta para Engenheira de Software Sênior.',
        },
        effectiveDate: next,
        payChange: true,
        summary: 'Lara conduz as entregas do time há seis meses e apoia quem está chegando.',
        approvedBy: ref('marta'),
        leadershipDecision: 'instead',
        status: 'leadership',
      },
    },
    [examplePromotionIds.pay]: {
      person: 'clara',
      by: 'sofia',
      leadership: 'jorge',
      levels: ['Pleno', 'Sênior'],
      status: 'running',
      steps: {
        proposal: 'done',
        leadership: 'done',
        tell: 'done',
        apply: 'done',
        notify: 'done',
        pay: 'awaiting_approval',
      },
      anchor: today(),
      details: {
        ask: {
          by: ref('sofia'),
          at: `${addDays(today(), -20)}T14:15:00Z`,
          source: 'slack',
          text: 'Quero promover a Clara, com aumento, a partir deste mês.',
        },
        effectiveDate: today(),
        payChange: true,
        summary: 'Clara renovou todas as contas grandes do ano e passou a cuidar da carteira do time.',
        approvedBy: ref('marta'),
        status: 'applied',
      },
    },
    [examplePromotionIds.asked]: {
      person: 'vitor',
      by: 'debora',
      leadership: 'henrique',
      status: 'awaiting_plan_approval',
      steps: {},
      anchor: null,
      details: {
        ask: {
          by: ref('debora'),
          at: `${today()}T12:20:00Z`,
          source: 'web',
          text: 'Vitor passa a responder pelo time de Dados, sem mudança de cargo.',
        },
        to: null,
        toNames: null,
      },
    },
    [examplePromotionIds.told]: {
      person: 'nina',
      by: 'livia',
      leadership: 'jorge',
      status: 'running',
      steps: { proposal: 'done', leadership: 'done', tell: 'waiting' },
      anchor: next,
      assignee: 'livia',
      details: {
        ask: {
          by: ref('livia'),
          at: `${addDays(today(), -9)}T16:00:00Z`,
          source: 'web',
          text: 'Nina passa para o time de Renovação, com a Sofia, a partir do mês que vem.',
        },
        to: {
          positionId: person('nina').positionId,
          teamId: exampleTeamIds.renewals ?? null,
          leaderId: person('sofia').id,
          seniorityId: null,
        },
        toNames: {
          position: position('nina'),
          seniority: 'Júnior',
          team: 'Renovação',
          leader: 'Sofia Rangel',
        },
        effectiveDate: next,
        payChange: false,
        summary: 'Nina quer trabalhar com escolas que já são clientes, e o time de Renovação tem uma vaga.',
        approvedBy: ref('marta'),
        status: 'approved',
      },
    },
    [examplePromotionIds.team]: {
      person: 'caetano',
      by: 'marta',
      leadership: 'teresa',
      status: 'running',
      steps: { proposal: 'done', leadership: 'done', tell: 'waiting' },
      anchor: next,
      assignee: 'marta',
      details: {
        ask: {
          by: ref('marta'),
          at: `${addDays(today(), -6)}T15:30:00Z`,
          source: 'web',
          text: 'Caetano passa a Pleno no mês que vem. Tocou sozinho as admissões do trimestre.',
        },
        effectiveDate: next,
        payChange: true,
        summary: 'Caetano tocou sozinho as admissões do trimestre e montou o roteiro de chegada.',
        approvedBy: ref('joana'),
        status: 'approved',
      },
    },
  }
}

const exampleOf = (requestId: string): Example => {
  const found = examples()[requestId]
  if (!found) throw new Error('the example does not exist')
  return found
}

export const isExample = (requestId: string) =>
  (Object.values(examplePromotionIds) as string[]).includes(requestId)

function stepsOf(example: Example): StepView[] {
  return (promotionStarter.steps as FlowStepDefinition[]).map((definition, index) => ({
    key: definition.key,
    position: index,
    definition,
    owner: definition.owner,
    approval: definition.approval,
    status: example.steps[definition.key] ?? 'pending',
    note: null,
    output: null,
    assigneeId: definition.owner === 'leader' && example.assignee ? person(example.assignee).id : null,
    dueDate: stepDates(definition, example.anchor).dueDate,
    canAct: true,
    canDecide: definition.approval !== null,
  }))
}

function requestOf(requestId: string): AdmissionRequest {
  const example = exampleOf(requestId)
  const waiting = waitingSteps(stepsOf(example))
  return {
    id: requestId,
    kind: 'position_change',
    title: `Cargo e salário · ${person(example.person).name}`,
    personId: person(example.person).id,
    requestedBy: person(example.by).id,
    status: example.status,
    anchorDate: example.anchor,
    error: null,
    createdAt: example.details.ask?.at ?? `${today()}T12:00:00Z`,
    closedAt: null,
    waitingOn: waiting.map((step) => step.owner),
    waitingSteps: waiting,
  }
}

export const promotionListExample = () => ({
  requests: Object.values(examplePromotionIds).map(requestOf),
})

export const openPromotionsExample = (): { requests: OpenRequest[] } => ({
  requests: Object.values(examplePromotionIds).map((id) => ({
    ...requestOf(id),
    steps: stepsOf(exampleOf(id)),
    canDecidePlan: true,
  })),
})

export function promotionExample(requestId: string): PromotionData {
  const example = exampleOf(requestId)
  const { positionId, teamId, leaderId } = person(example.person)
  const from = { positionId, teamId, leaderId, seniorityId: null }
  const [level, nextLevel] = example.levels ?? ['Júnior', 'Pleno']
  const leader = exampleOrg.people.find((item) => item.id === leaderId)?.name ?? null
  const fromNames = {
    position: position(example.person),
    seniority: level,
    team: team(example.person),
    leader,
  }
  const view: RequestView = {
    request: requestOf(requestId),
    template: null,
    steps: stepsOf(example),
    canDecidePlan: true,
  }
  return {
    view,
    details: {
      requestId,
      person: { ...ref(example.person), startDate: person(example.person).startDate },
      ask: { by: ref(example.by), at: view.request.createdAt, source: 'web', text: '' },
      from,
      to: { ...from, seniorityId: senior },
      fromNames,
      toNames: { ...fromNames, seniority: nextLevel },
      changes: [],
      effectiveDate: null,
      payChange: false,
      summary: null,
      history: [],
      adjustment: null,
      approvedBy: null,
      leadership: ref(example.leadership),
      leadershipDecision: 'own',
      canCorrect: false,
      status: 'proposal',
      ...example.details,
    },
  }
}

export const payExample = (): PayView => ({
  current: 'R$ 2.200,00',
  band: { low: 'R$ 2.800,00', high: 'R$ 3.400,00', people: 4 },
})
