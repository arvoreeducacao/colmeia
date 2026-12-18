import { describe, expect, it } from 'vitest'
import type { ActionContext } from './engine.js'
import { createHandoffActions } from './handoff.js'
import type { FlowRequest, FlowStep } from './model.js'

const request = {
  id: 'request-1',
  title: 'Admissão · Rafael Couto',
  personId: null,
  anchorDate: '2027-02-01',
} as unknown as FlowRequest

const step = {
  id: 'step-1',
  requestId: 'request-1',
  key: 'accounts',
  owner: 'agent',
  approval: 'people_team',
  status: 'pending',
  output: null,
  definition: { action: 'request_accounts', name: 'Pedir as contas ao TI', detail: 'e-mail e Slack' },
} as unknown as FlowStep

const context = { request, step, lessons: [], now: new Date('2027-01-20T12:00:00Z'), today: '2027-01-20' }

const actions = createHandoffActions(
  {
    core: { getPerson: async () => undefined, listPositions: async () => [], listTeams: async () => [] },
    steps: async () => [],
    roles: { holders: async () => [] },
    itBoard: null,
    timeZone: 'America/Sao_Paulo',
  },
  'admission',
)

describe('a handoff to the IT board before the board is connected', () => {
  it('keeps the request text ready and says it goes alone once the board is connected', async () => {
    const accounts = actions.find((action) => action.key === 'request_accounts')
    const result = await accounts?.run(context as unknown as ActionContext)
    expect(result?.status).toBe('waiting')
    expect(result?.note).toBe(
      'O pedido vai sozinho para o quadro do TI quando ele for ligado na Colmeia. Até lá, copie o texto abaixo, mande ao TI e marque como feito.',
    )
    expect(result?.output).toEqual({
      draft: {
        title: 'Contas para Rafael Couto, início em 1/2',
        body: expect.stringContaining('Criar: e-mail e Slack.'),
      },
      sentAt: null,
    })
  })
})
