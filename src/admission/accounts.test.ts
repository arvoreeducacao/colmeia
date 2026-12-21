import { describe, expect, it } from 'vitest'
import type { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { ActionContext, FlowEngine } from '../flows/engine.js'
import type { FlowRequest, FlowStep } from '../flows/model.js'
import { type AccessItem, AdmissionService, type PendingAccess } from './service.js'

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
  manualContract?: boolean
  pending: PendingAccess[]
  granted: AccessItem[]
  tasks?: { action: 'grant' | 'revoke' }[]
  positionId?: string | null
  personId?: string | null
  arrival?: { signUpSystems: string[] }
}) {
  const opened: string[] = []
  const granted: string[] = []
  const steps = options.contract
    ? [
        {
          key: 'contract',
          status: options.contract,
          definition: { action: options.manualContract ? null : 'send_contract' },
        },
      ]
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
      openTasks: async (personId: string) => {
        opened.push(personId)
      },
      ...(options.tasks ? { openTasksFor: async () => options.tasks } : {}),
      ...(options.arrival
        ? {
            runGrants: async (personId: string) => {
              granted.push(`${opened.length}:${personId}`)
            },
            signUpSystems: options.arrival.signUpSystems,
          }
        : {}),
    },
  } as unknown as ConstructorParameters<typeof AdmissionService>[0])
  const action = service.agent().actions.find((item) => item.key === 'request_accounts')
  if (!action) throw new Error('no accounts action')
  const ctx = {
    request: { id: 'r1', personId: options.personId === undefined ? 'p1' : options.personId } as FlowRequest,
    now: new Date('2027-03-20T12:00:00Z'),
  } as ActionContext
  return { run: () => action.run(ctx), opened, granted }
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
    const unsignedByHand = setup({ contract: 'waiting', manualContract: true, pending: [], granted: [] })
    expect(await unsignedByHand.run()).toMatchObject({
      status: 'waiting',
      note: 'Abre quando o contrato for assinado.',
    })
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

  it('shows what each system is doing and the error ready to read', async () => {
    const { run } = setup({
      contract: 'done',
      pending: [
        { ...google, state: 'error', error: 'O Google recusou o e-mail.' },
        { ...slack, state: 'open' },
        { systemId: 'reading', name: 'Plataforma da Árvore', state: 'running' },
      ],
      granted: [],
      tasks: [{ action: 'grant' }, { action: 'grant' }, { action: 'grant' }],
    })
    expect(await run()).toMatchObject({
      status: 'waiting',
      note: 'E-mail de trabalho: bianca.prado@example.com. Com erro: Google Workspace (O Google recusou o e-mail.). Criando agora: Plataforma da Árvore. Esperando Gente aprovar em Acessos: Slack.',
      output: {
        systems: [
          { systemId: 'google', state: 'error', error: 'O Google recusou o e-mail.' },
          { systemId: 'reading', state: 'running' },
          { systemId: 'slack', state: 'open' },
        ],
      },
    })
  })

  it('orders the package grants right after opening them, once the contract is signed', async () => {
    const waiting = setup({ contract: 'waiting', pending: [], granted: [], arrival: { signUpSystems: [] } })
    await waiting.run()
    expect(waiting.granted).toEqual([])
    const { run, granted } = setup({
      contract: 'done',
      pending: [
        { ...slack, state: 'open' },
        { ...github, state: 'error', error: 'Falta o login do GitHub.' },
      ],
      granted: [google],
      tasks: [{ action: 'grant' }, { action: 'grant' }],
      arrival: { signUpSystems: ['slack'] },
    })
    expect(await run()).toMatchObject({
      status: 'waiting',
      note: 'E-mail de trabalho: bianca.prado@example.com. Com erro: GitHub (Falta o login do GitHub.). Esperando a pessoa criar a conta pelo link do e-mail de boas-vindas: Slack. Prontas: Google Workspace.',
    })
    expect(granted).toEqual(['1:p1'])
  })

  it('closes when no grant task is open, even with a revoke task left', async () => {
    const { run } = setup({ contract: 'done', pending: [], granted: [github], tasks: [{ action: 'revoke' }] })
    expect(await run()).toMatchObject({
      status: 'done',
      note: 'E-mail de trabalho: bianca.prado@example.com. Prontas: GitHub.',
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

describe('the first week of an admission', () => {
  const applicationId = '11111111-1111-4111-8111-111111111111'

  function setupWeek(granted: AccessItem[]) {
    const events: { attendeePersonIds: string[]; guestEmails: string[]; startsAt: string }[] = []
    const service = new AdmissionService({
      engine: { stepsOf: async () => [] } as unknown as FlowEngine,
      core: {
        getPerson: async (id: string) => (id === 'p1' ? person : { ...person, id, name: 'Vera Lima' }),
      } as unknown as CoreStore,
      hires: {
        hire: async () => ({ applicationId, email: 'bianca@example.org', candidateName: 'Bianca Prado' }),
      },
      calendar: {
        busy: async () => [],
        createEvent: async (event: (typeof events)[number]) => {
          events.push(event)
          return { eventId: `e${events.length}`, meetingUrl: null }
        },
      },
      access: { personAccess: async () => ({ pending: [], granted }) },
    } as unknown as ConstructorParameters<typeof AdmissionService>[0])
    const action = service.agent().actions.find((item) => item.key === 'schedule_meetings')
    if (!action) throw new Error('no meetings action')
    const ctx = {
      request: {
        id: 'r1',
        personId: 'p1',
        anchorDate: '2027-04-05',
        subjectRef: `application:${applicationId}`,
        requestedBy: '99999999-9999-4999-8999-999999999999',
      } as FlowRequest,
      step: {
        attempts: 0,
        output: null,
        definition: {
          meetings: [
            { key: 'welcome', title: 'Boas-vindas', day: 0, time: '09:00', minutes: 60, with: 'people_team' },
          ],
        },
      } as unknown as FlowStep,
      now: new Date('2027-03-30T12:00:00Z'),
    } as ActionContext
    return {
      run: (output?: unknown) => action.run({ ...ctx, step: { ...ctx.step, output } as FlowStep }),
      events,
    }
  }

  it('waits for the Google account so the invites land on the work calendar', async () => {
    const { run, events } = setupWeek([slack])
    expect(await run()).toMatchObject({ status: 'waiting' })
    expect(events).toEqual([])
  })

  it('invites the new person by the work account, in São Paulo time, once per meeting', async () => {
    const { run, events } = setupWeek([google])
    const first = await run()
    expect(first).toMatchObject({ status: 'done', note: '1 reunião marcada.' })
    expect(events).toEqual([
      expect.objectContaining({
        attendeePersonIds: ['99999999-9999-4999-8999-999999999999', 'p1'],
        guestEmails: [],
        startsAt: '2027-04-05T12:00:00.000Z',
      }),
    ])
    await run(first.output)
    expect(events).toHaveLength(1)
  })
})

describe('the WhatsApp of the documents request', () => {
  const build = (documentsWhatsApp: boolean | undefined) =>
    new AdmissionService({
      documentsWhatsApp,
      documentsTemplate: 'admission_documents',
    } as unknown as ConstructorParameters<typeof AdmissionService>[0]) as unknown as {
      documentsWhatsApp(name: string, link: string, moment: 'first' | 'reminder', orgName: string): unknown
    }

  it('sends nothing on WhatsApp while the switch is off', () => {
    expect(build(undefined).documentsWhatsApp('Bia', 'https://x/l', 'first', 'Árvore')).toBeUndefined()
    expect(build(false).documentsWhatsApp('Bia', 'https://x/l', 'reminder', 'Árvore')).toBeUndefined()
  })

  it('adds the approved template when the switch is on', () => {
    expect(build(true).documentsWhatsApp('Bia', 'https://x/l', 'first', 'Árvore')).toMatchObject({
      template: { name: 'admission_documents', language: 'pt_BR', params: ['Bia', 'https://x/l'] },
    })
  })
})
