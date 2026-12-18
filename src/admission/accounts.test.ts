import { describe, expect, it } from 'vitest'
import type { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { ActionContext, FlowEngine } from '../flows/engine.js'
import type { FlowRequest, FlowStep } from '../flows/model.js'
import { type AccessItem, AdmissionService } from './service.js'

const person: Person = {
  id: 'p1',
  name: 'Bianca Prado',
  preferredName: null,
  workEmail: 'bianca.prado@example.com',
  positionId: 'pos',
  teamId: null,
  leaderId: null,
  status: 'candidate_hired',
  startDate: '2027-04-05',
  endDate: null,
}

function setup(options: {
  contract: FlowStep['status'] | null
  pending: AccessItem[]
  granted: AccessItem[]
  positionId?: string | null
  personId?: string | null
}) {
  const opened: string[] = []
  const steps = options.contract
    ? [{ key: 'contract', status: options.contract, definition: { action: 'send_contract' } }]
    : []
  const service = new AdmissionService({
    engine: { stepsOf: async () => steps } as unknown as FlowEngine,
    core: {
      getPerson: async () => ({
        ...person,
        positionId: options.positionId === undefined ? person.positionId : options.positionId,
      }),
    } as unknown as CoreStore,
    access: {
      personAccess: async () => ({ pending: options.pending, granted: options.granted }),
      openTasks: async (personId) => {
        opened.push(personId)
      },
    },
  } as unknown as ConstructorParameters<typeof AdmissionService>[0])
  const action = service.agent().actions.find((item) => item.key === 'request_accounts')
  if (!action) throw new Error('no accounts action')
  const ctx = {
    request: { id: 'r1', personId: options.personId === undefined ? 'p1' : options.personId } as FlowRequest,
    now: new Date('2027-03-20T12:00:00Z'),
  } as ActionContext
  return { run: () => action.run(ctx), opened }
}

const google = { systemId: 'google', name: 'Google Workspace' }
const slack = { systemId: 'slack', name: 'Slack' }
const github = { systemId: 'github', name: 'GitHub' }

describe('the accounts step of an admission', () => {
  it('waits for the approved record and the signed contract before opening anything', async () => {
    const noPerson = setup({ contract: null, pending: [], granted: [], personId: null })
    expect(await noPerson.run()).toMatchObject({
      status: 'waiting',
      note: 'Abre quando Gente aprovar o cadastro.',
    })
    const unsigned = setup({ contract: 'waiting', pending: [], granted: [] })
    expect(await unsigned.run()).toMatchObject({
      status: 'waiting',
      note: 'Abre quando o contrato for assinado.',
    })
    expect(unsigned.opened).toEqual([])
  })

  it('asks for the role when the record has none', async () => {
    const { run } = setup({ contract: 'done', pending: [], granted: [], positionId: null })
    expect(await run()).toMatchObject({ status: 'waiting', output: { missing: 'position' } })
  })

  it('opens the access tasks and follows each system, Google first', async () => {
    const { run, opened } = setup({ contract: 'done', pending: [slack, google], granted: [github] })
    const result = await run()
    expect(opened).toEqual(['p1'])
    expect(result).toMatchObject({
      status: 'waiting',
      note: 'E-mail de trabalho: bianca.prado@example.com. Esperando Gente aprovar em Acessos: Google Workspace e Slack. Prontas: GitHub.',
      output: {
        workEmail: 'bianca.prado@example.com',
        systems: [
          { systemId: 'google', status: 'pending' },
          { systemId: 'github', status: 'done' },
          { systemId: 'slack', status: 'pending' },
        ],
      },
    })
  })

  it('closes when no access task is open', async () => {
    const { run } = setup({ contract: 'done', pending: [], granted: [slack, google] })
    expect(await run()).toMatchObject({
      status: 'done',
      note: 'E-mail de trabalho: bianca.prado@example.com. Prontas: Google Workspace e Slack.',
    })
  })
})
