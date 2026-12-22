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

const context = {
  request,
  step,
  definition: {},
  lessons: [],
  now: new Date('2027-01-20T12:00:00Z'),
  today: '2027-01-20',
}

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

describe('the accounts of a newcomer', () => {
  it('is a task Gente does from the admission form, never a card for IT', async () => {
    const accounts = actions.find((action) => action.key === 'request_accounts')
    const result = await accounts?.run(context as unknown as ActionContext)
    expect(result?.status).toBe('done')
    expect(result?.note).toBe(
      'Lista pronta para Gente criar as contas do pacote do cargo e aprovar aqui quando terminar.',
    )
    const approved = await accounts?.approved?.({
      ...context,
      step: { ...step, output: result?.output },
    } as unknown as ActionContext)
    expect(approved?.note).toBe('Aprovado.')
    expect(approved?.output).toMatchObject({ refs: [] })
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

  it('goes to the leader Gente chose when the admission has no person yet', async () => {
    const { brief, sent } = leaderActions(null)
    const chosen = {
      ...briefContext,
      request: { ...request, personId: null },
      step: { ...briefContext.step, output: { missing: 'leader', leaderId: lead.id } },
    } as ActionContext
    const ready = await brief?.run(chosen)
    expect(ready?.status).toBe('done')
    expect(ready?.output).toMatchObject({ leaderId: lead.id })
    const approved = await brief?.approved?.({
      ...chosen,
      step: { ...chosen.step, output: ready?.output },
    } as ActionContext)
    expect(approved?.output).toMatchObject({ leaderId: lead.id })
    expect(sent).toEqual([
      { user: 'caio.prado@example.com', text: expect.stringContaining('Chegada de Rafael Couto') },
    ])
  })
})

describe('the equipment return on offboarding', () => {
  it('goes to DP and Adm on Slack once Gente approves, never to the IT board', async () => {
    const cards: unknown[] = []
    const sent: { user: string; text: string }[] = []
    const offboarding = createHandoffActions(
      {
        core: {
          getPerson: async () => newcomer,
          listPositions: async () => [],
          listTeams: async () => [],
        } as never,
        steps: async () => [],
        roles: { holders: async () => [lead.id] },
        board: {
          open: async (card) => {
            cards.push(card)
            return { id: 'TI-1' }
          },
          note: async () => undefined,
          close: async () => undefined,
        },
        itBoard: 'ti',
        direct: {
          userByEmail: async (email: string) => email,
          direct: async (user: string, message: { text: string }) => {
            sent.push({ user, text: message.text })
            return { channel: 'D1', ts: '1' }
          },
        } as never,
        timeZone: 'America/Sao_Paulo',
      },
      'offboarding',
    )
    for (const key of ['request_equipment_return', 'request_revoke']) {
      const action = offboarding.find((candidate) => candidate.key === key)
      const ctx = {
        ...context,
        request: { ...request, personId: newcomer.id, anchorDate: '2027-01-29' },
        step: { ...step, key, definition: { action: key, name: key, detail: null } },
      } as unknown as ActionContext
      const ready = await action?.run(ctx)
      expect(ready?.status).toBe('done')
      if (key === 'request_revoke')
        expect(JSON.stringify(ready?.output)).toContain(
          'Sem remoção automática ainda, tirar também: Bitwarden, ZumZum, Notion, Claude, Cursor, N8N.',
        )
      await action?.approved?.({ ...ctx, step: { ...ctx.step, output: ready?.output } } as ActionContext)
    }
    expect(cards).toEqual([])
    expect(sent).toEqual([
      {
        user: 'aurora.lins@example.com',
        text: expect.stringContaining('Devolução do equipamento de Aurora Lins'),
      },
    ])
  })
})

describe('a handoff that reaches nobody on Slack', () => {
  const equipmentFor = (holders: string[], userByEmail: (email: string) => Promise<string | null>) => {
    const sent: string[] = []
    const built = createHandoffActions(
      {
        core: {
          getPerson: async (id: string) => [newcomer, lead].find((person) => person.id === id),
          listPositions: async () => [],
          listTeams: async () => [],
        } as never,
        steps: async () => [],
        roles: { holders: async () => holders },
        itBoard: null,
        direct: {
          userByEmail,
          direct: async (user: string) => {
            sent.push(user)
            return { channel: 'D1', ts: '1' }
          },
        } as never,
        timeZone: 'America/Sao_Paulo',
      },
      'admission',
    )
    const ctx = {
      ...context,
      request: { ...request, personId: newcomer.id, anchorDate: '2027-01-29' },
      step: {
        ...step,
        key: 'equipment',
        definition: { action: 'request_equipment', name: 'Envio do equipamento', detail: null },
      },
    } as unknown as ActionContext
    return { action: built.find((candidate) => candidate.key === 'request_equipment'), ctx, sent }
  }

  it('offers the text to send by hand when nobody holds the payroll role', async () => {
    const { action, ctx } = equipmentFor([], async (email) => email)
    const result = await action?.run(ctx)
    expect(result?.status).toBe('waiting')
    expect(result?.note).toContain('Ninguém tem o papel de DP')
    expect(result?.output).toMatchObject({ sentAt: null })
  })

  it('does not say it was sent when no holder is found on Slack', async () => {
    const { action, ctx, sent } = equipmentFor([lead.id], async () => null)
    const ready = await action?.run(ctx)
    expect(ready?.status).toBe('done')
    const approved = await action?.approved?.({
      ...ctx,
      step: { ...ctx.step, output: ready?.output },
    } as ActionContext)
    expect(sent).toEqual([])
    expect(approved?.status).toBe('waiting')
    expect(approved?.note).toContain('não chegou a ninguém')
    expect(approved?.output).toMatchObject({ sentAt: null })
  })

  it('does not say a reminder was sent when nobody got it', async () => {
    const { action, ctx } = equipmentFor([lead.id], async () => null)
    const ready = await action?.run(ctx)
    const reminded = await action?.run({
      ...ctx,
      step: { ...ctx.step, output: { ...(ready?.output as object), sentAt: '2027-01-19T12:00:00.000Z' } },
    } as ActionContext)
    expect(reminded?.note).toBe('O lembrete não chegou a ninguém no Slack.')
  })
})

describe('the note of a handoff waiting for approval', () => {
  it('comes from the current code, so old notes can be refreshed', () => {
    expect(pendingReadyNote('request_equipment')).toBe('Pronto para mandar para o DP e a Adm, no Slack.')
    expect(pendingReadyNote('send_contract')).toBeNull()
  })
})

describe('the reminder to delete the account of who left', () => {
  const reminder = (open: string[]) => {
    const sent: string[] = []
    const revoke = createHandoffActions(
      {
        core: {
          getPerson: async () => newcomer as never,
          listPositions: async () => [],
          listTeams: async () => [],
        },
        steps: async () => [],
        roles: { holders: async () => [newcomer.id] },
        itBoard: null,
        direct: {
          userByEmail: async () => 'U1',
          direct: async (_user, message) => {
            sent.push(message.text)
            return { channel: 'D1', ts: '1.0' }
          },
        },
        timeZone: 'America/Sao_Paulo',
        openBeforeDeletion: async () => open,
        linkTo: (id) => `https://people.example.com/offboardings/${id}`,
      },
      'offboarding',
    ).find((action) => action.key === 'request_revoke')
    const run = revoke?.run({
      ...context,
      request: { ...request, personId: newcomer.id },
      now: new Date('2027-03-03T12:00:00Z'),
      step: { ...step, output: { draft: { title: 'a', body: 'b' }, sentAt: '2027-02-01T12:00:00Z' } },
    } as unknown as ActionContext)
    return { sent, run }
  }

  it('asks to keep the account while something is open, and comes back in three days', async () => {
    const { sent, run } = reminder([
      'dizer quem recebe os e-mails',
      'escolher os arquivos do Drive que ficam',
    ])
    const result = await run
    expect(result).toMatchObject({ status: 'waiting', output: { sentAt: '2027-02-01T12:00:00Z' } })
    expect(result?.wakeAt?.toISOString().slice(0, 10)).toBe('2027-03-06')
    expect(sent).toEqual([
      '*Não exclua ainda a conta do Google de Aurora Lins*\nJá faz 30 dias da saída, e falta dizer quem recebe os e-mails e escolher os arquivos do Drive que ficam.\n<https://people.example.com/offboardings/request-1|Abrir o desligamento>',
    ])
  })

  it('says the account can go when nothing is open', async () => {
    const { sent, run } = reminder([])
    expect(await run).toMatchObject({ status: 'done' })
    expect(sent).toEqual([
      'Lembrete: já faz 30 dias da saída de Aurora Lins. Pode excluir a conta do Google.',
    ])
  })
})
