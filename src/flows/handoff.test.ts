import { describe, expect, it } from 'vitest'
import type { ActionContext } from './engine.js'
import { createHandoffActions, pendingReadyNote } from './handoff.js'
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

  it('names the person of this admission from the approved record, not from the request title', async () => {
    const recordStep = {
      ...step,
      key: 'record',
      status: 'done',
      definition: { action: 'draft_record', name: 'Cadastro da pessoa' },
      output: { record: { name: 'Aurora Lins', preferredName: null } },
    } as unknown as FlowStep
    const named = createHandoffActions(
      {
        core: { getPerson: async () => undefined, listPositions: async () => [], listTeams: async () => [] },
        steps: async () => [recordStep],
        roles: { holders: async () => [] },
        itBoard: null,
        timeZone: 'America/Sao_Paulo',
      },
      'admission',
    )
    for (const key of ['request_accounts', 'request_equipment']) {
      const action = named.find((candidate) => candidate.key === key)
      const result = await action?.run({
        ...context,
        step: { ...step, definition: { ...step.definition, action: key } },
      } as unknown as ActionContext)
      if (!result) throw new Error(`no result for ${key}`)
      const { draft } = result.output as { draft: { title: string; body: string } }
      expect(draft.title).toContain('Aurora Lins')
      expect(draft.body).toContain('Aurora Lins começa em 1/2')
      expect(`${draft.title} ${draft.body}`).not.toContain('Rafael Couto')
    }
  })
})

const newcomer = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Aurora Lins',
  preferredName: null,
  workEmail: 'aurora.lins@example.com',
  positionId: null,
  teamId: '00000000-0000-4000-8000-0000000000aa',
  leaderId: null,
  status: 'onboarding',
  startDate: '2027-02-01',
  endDate: null,
}
const lead = {
  ...newcomer,
  id: '00000000-0000-4000-8000-000000000002',
  name: 'Caio Prado',
  workEmail: 'caio.prado@example.com',
  teamId: null,
}

const leaderActions = (teamLead: string | null) => {
  const sent: { user: string; text: string }[] = []
  const built = createHandoffActions(
    {
      core: {
        getPerson: async (id: string) => [newcomer, lead].find((person) => person.id === id),
        listPositions: async () => [],
        listTeams: async () => [{ id: newcomer.teamId, name: 'Produto', parentId: null, leadId: teamLead }],
      } as never,
      steps: async () => [],
      roles: { holders: async () => [] },
      itBoard: null,
      direct: {
        userByEmail: async (email: string) => email,
        direct: async (user: string, message: { text: string }) => {
          sent.push({ user, text: message.text })
          return { channel: 'D1', ts: '1' }
        },
      } as never,
      timeZone: 'America/Sao_Paulo',
    },
    'admission',
  )
  return { brief: built.find((action) => action.key === 'brief_leader'), sent }
}

const briefContext = {
  ...context,
  request: { ...request, personId: newcomer.id },
  step: {
    ...step,
    key: 'leader',
    definition: { action: 'brief_leader', name: 'Avisar a liderança', detail: null },
  },
} as unknown as ActionContext

describe('the arrival notice to the leader', () => {
  it('goes to the team lead when the person has no leader of their own', async () => {
    const { brief, sent } = leaderActions(lead.id)
    const ready = await brief?.run(briefContext)
    expect(ready?.status).toBe('done')
    await brief?.approved?.({
      ...briefContext,
      step: { ...briefContext.step, output: ready?.output },
    } as ActionContext)
    expect(sent).toEqual([
      { user: 'caio.prado@example.com', text: expect.stringContaining('Chegada de Aurora Lins') },
    ])
  })

  it('waits for Gente to fill the leader instead of offering text to copy', async () => {
    const { brief } = leaderActions(null)
    const result = await brief?.run(briefContext)
    expect(result?.status).toBe('waiting')
    expect(result?.output).toEqual({ missing: 'leader' })
    expect(result?.note).toContain('o aviso sai sozinho')
    expect(result?.wakeAt).toBeInstanceOf(Date)
  })
})

describe('the equipment return on offboarding', () => {
  it('opens a card on the IT board once Gente approves', async () => {
    const cards: { board: string; title: string }[] = []
    const offboarding = createHandoffActions(
      {
        core: {
          getPerson: async () => newcomer,
          listPositions: async () => [],
          listTeams: async () => [],
        } as never,
        steps: async () => [],
        roles: { holders: async () => [] },
        board: {
          open: async (card) => {
            cards.push(card)
            return { id: 'TI-1' }
          },
          note: async () => undefined,
          close: async () => undefined,
        },
        itBoard: 'ti',
        timeZone: 'America/Sao_Paulo',
      },
      'offboarding',
    )
    const action = offboarding.find((candidate) => candidate.key === 'request_equipment_return')
    const ctx = {
      ...context,
      request: { ...request, personId: newcomer.id, anchorDate: '2027-01-29' },
      step: {
        ...step,
        key: 'equipment',
        definition: { action: 'request_equipment_return', name: 'Devolução', detail: null },
      },
    } as unknown as ActionContext
    const ready = await action?.run(ctx)
    expect(ready?.status).toBe('done')
    const sent = await action?.approved?.({
      ...ctx,
      step: { ...ctx.step, output: ready?.output },
    } as ActionContext)
    expect(cards).toEqual([
      {
        board: 'ti',
        title: 'Devolução do equipamento de Aurora Lins, último dia 29/1',
        description: expect.stringContaining('Recolher:'),
      },
    ])
    expect(sent?.output).toMatchObject({ refs: ['TI-1'] })
  })
})

describe('the ready note', () => {
  it('reads "para o TI", not "a o TI"', async () => {
    const ready = createHandoffActions(
      {
        core: { getPerson: async () => undefined, listPositions: async () => [], listTeams: async () => [] },
        steps: async () => [],
        roles: { holders: async () => [] },
        board: {
          open: async () => ({ id: 'TI-1' }),
          note: async () => undefined,
          close: async () => undefined,
        },
        itBoard: 'ti',
        timeZone: 'America/Sao_Paulo',
      },
      'admission',
    ).find((action) => action.key === 'request_accounts')
    const result = await ready?.run(context as unknown as ActionContext)
    expect(result?.note).toBe('Pronto para mandar para o TI, no quadro de pedidos.')
  })
})

describe('the note of a handoff waiting for approval', () => {
  it('comes from the current code, so old notes can be refreshed', () => {
    expect(pendingReadyNote('request_revoke')).toBe('Pronto para mandar para o TI, no quadro de pedidos.')
    expect(pendingReadyNote('send_contract')).toBeNull()
  })
})
