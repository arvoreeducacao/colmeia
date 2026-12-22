import { describe, expect, it } from 'vitest'
import { createMcpRequestBoard, loadRequestBoardConfig } from './board.js'
import { blankDefinition } from './engine.js'
import {
  canStart,
  type FlowStep,
  type FlowStepDefinition,
  flowDefinitionSchema,
  importedStep,
  isImported,
  OUTSIDE_IMPORT,
  stepDates,
  waitingOn,
  waitingSteps,
} from './model.js'
import { planPrompt } from './planner.js'

const stepDefinition = (key: string, extra: Partial<FlowStepDefinition> = {}): FlowStepDefinition => ({
  key,
  name: key,
  detail: null,
  day: 0,
  until: true,
  owner: 'agent',
  action: 'do_it',
  prepares: null,
  approval: null,
  collects: [],
  meetings: [],
  ...extra,
})

const step = (position: number, status: FlowStep['status'], extra: Partial<FlowStepDefinition> = {}) => {
  const definition = stepDefinition(`s${position}`, extra)
  return { position, status, approval: definition.approval, runsOn: null, definition }
}

describe('who a request waits on', () => {
  const step = (
    owner: FlowStep['owner'],
    approval: FlowStep['approval'],
    status: FlowStep['status'],
    dueDate: string | null = null,
  ) => ({ owner, approval, status, dueDate, definition: stepDefinition(`${owner}-${status}`) })

  it('lists the people waiting to act or approve, once each, and never the agent', () => {
    expect(
      waitingOn([
        step('payroll', null, 'waiting'),
        step('agent', 'payroll', 'awaiting_approval'),
        step('agent', 'people_team', 'awaiting_approval'),
        step('agent', null, 'waiting'),
        step('leader', null, 'pending'),
        step('person', null, 'done'),
      ]),
    ).toEqual(['payroll', 'people_team'])
    expect(waitingOn([])).toEqual([])
  })

  it('names each waiting step with its due date, the soonest first', () => {
    expect(
      waitingSteps([
        step('payroll', null, 'waiting', '2027-01-01'),
        step('agent', 'payroll', 'awaiting_approval', '2026-12-30'),
        step('people_team', null, 'waiting'),
        step('agent', null, 'waiting', '2026-12-20'),
      ]),
    ).toEqual([
      { owner: 'payroll', name: 'agent-awaiting_approval', dueDate: '2026-12-30' },
      { owner: 'payroll', name: 'payroll-waiting', dueDate: '2027-01-01' },
      { owner: 'people_team', name: 'people_team-waiting', dueDate: null },
    ])
  })
})

describe('flow template definition', () => {
  it('accepts the blank template and refuses an agent step without an action or a repeated key', () => {
    expect(flowDefinitionSchema.safeParse(blankDefinition()).success).toBe(true)
    const base = blankDefinition()
    expect(
      flowDefinitionSchema.safeParse({ ...base, steps: [stepDefinition('a', { action: null })] }).success,
    ).toBe(false)
    expect(
      flowDefinitionSchema.safeParse({ ...base, steps: [stepDefinition('a'), stepDefinition('a')] }).success,
    ).toBe(false)
  })

  it('counts the due date from the anchor and runs a step on its day unless it says "by that day"', () => {
    expect(stepDates({ day: -3, until: true, collects: [] }, '2027-01-11')).toEqual({
      dueDate: '2027-01-08',
      runsOn: null,
    })
    expect(stepDates({ day: 45, until: false, collects: [] }, '2027-01-11')).toEqual({
      dueDate: '2027-02-25',
      runsOn: '2027-02-25',
    })
    expect(stepDates({ day: 1, until: false, collects: [] }, null)).toEqual({ dueDate: null, runsOn: null })
  })

  it('writes a scheduled e-mail days before it goes out, always on a working day', () => {
    const email = { day: -2, until: false, collects: [], action: 'draft_email' }
    expect(stepDates(email, '2027-01-11')).toEqual({ dueDate: '2027-01-08', runsOn: '2027-01-03' })
    expect(stepDates({ ...email, until: true }, '2027-01-11')).toEqual({
      dueDate: '2027-01-09',
      runsOn: null,
    })
  })

  it('moves a document deadline that falls on a weekend or a holiday to the working day before', () => {
    const collects = [{ key: 'id', name: 'RG', required: true }] as never
    expect(stepDates({ day: -10, until: true, collects }, '2027-01-04').dueDate).toBe('2026-12-24')
    expect(stepDates({ day: -10, until: true, collects }, '2027-01-11').dueDate).toBe('2026-12-31')
    expect(stepDates({ day: -2, until: true, collects }, '2027-01-11').dueDate).toBe('2027-01-08')
    expect(stepDates({ day: -3, until: true, collects }, '2027-01-11', new Set(['2027-01-08'])).dueDate).toBe(
      '2027-01-07',
    )
    expect(stepDates({ day: -10, until: true, collects: [] }, '2027-01-04').dueDate).toBe('2026-12-25')
  })
})

describe('when a step starts', () => {
  it('waits for the earlier steps to start and for every earlier approval point', () => {
    const waitingOnOutside = [step(0, 'waiting'), step(1, 'pending')]
    expect(canStart(waitingOnOutside, waitingOnOutside[1] as never, '2027-01-01', true)).toBe(true)
    const approvalOpen = [step(0, 'awaiting_approval', { approval: 'people_team' }), step(1, 'pending')]
    expect(canStart(approvalOpen, approvalOpen[1] as never, '2027-01-01', true)).toBe(false)
    const notStarted = [step(0, 'pending'), step(1, 'pending')]
    expect(canStart(notStarted, notStarted[1] as never, '2027-01-01', true)).toBe(false)
    const failed = [step(0, 'failed'), step(1, 'pending')]
    expect(canStart(failed, failed[1] as never, '2027-01-01', true)).toBe(false)
  })

  it('lets the contract and the work before the first day go on while the documents come in', () => {
    const documents = step(0, 'waiting', { approval: 'people_team', action: 'request_documents' })
    const contract = step(1, 'pending', { action: 'send_contract' })
    const meetings = step(2, 'pending', { action: 'schedule_meetings' })
    const welcome = step(3, 'pending', { action: 'send_welcome' })
    expect(canStart([documents, contract], contract as never, '2027-01-01', true)).toBe(true)
    const started = [documents, { ...contract, status: 'waiting' as const }, meetings, welcome]
    expect(canStart(started, meetings as never, '2027-01-01', true)).toBe(true)
    const met = [documents, started[1], { ...meetings, status: 'done' as const }, welcome]
    expect(canStart(met, welcome as never, '2027-01-01', true)).toBe(false)
    const notAsked = [{ ...documents, status: 'pending' as const }, contract]
    expect(canStart(notAsked, contract as never, '2027-01-01', true)).toBe(false)
  })

  it('waits for its day and for the anchor date when it runs on a given day', () => {
    const later = { ...step(0, 'pending', { until: false }), runsOn: '2027-01-10' }
    expect(canStart([later], later as never, '2027-01-09', true)).toBe(false)
    expect(canStart([later], later as never, '2027-01-10', true)).toBe(true)
    const onDay = step(0, 'pending', { until: false })
    expect(canStart([onDay], onDay as never, '2027-01-10', false)).toBe(false)
  })
})

describe('a step that hands work to someone else', () => {
  it('does not hold the later steps once it started', () => {
    const handoff = {
      ...step(1, 'awaiting_approval', { action: 'request_accounts', approval: 'people_team' }),
    }
    const later = step(2, 'pending')
    expect(canStart([handoff, later], later, '2027-01-10', true)).toBe(true)
    const pendingHandoff = step(1, 'pending', { action: 'request_accounts', approval: 'people_team' })
    expect(canStart([pendingHandoff, later], later, '2027-01-10', true)).toBe(false)
    const plainApproval = step(1, 'awaiting_approval', { approval: 'people_team' })
    expect(canStart([plainApproval, later], later, '2027-01-10', true)).toBe(false)
  })
})

describe('an imported request', () => {
  const keep = new Set(['request_accounts'])
  it('is known by its subject', () => {
    expect(isImported({ subjectRef: 'import:slack-list:abc' })).toBe(true)
    expect(isImported({ subjectRef: 'offboarding:abc' })).toBe(false)
  })

  it('skips what the source list did not track and dates the rest from the anchor', () => {
    expect(importedStep(stepDefinition('record', { day: -30 }), undefined, '2027-01-04')).toMatchObject({
      status: 'skipped',
      note: OUTSIDE_IMPORT,
      dueDate: '2026-12-05',
    })
  })

  it('keeps an approved hand-off as the agent step and turns any other agent action into a person step', () => {
    const accounts = stepDefinition('accounts', { action: 'request_accounts', approval: 'people_team' })
    expect(importedStep(accounts, { done: ['Slack'], open: ['Alias'] }, null, keep)).toMatchObject({
      definition: { owner: 'agent', action: 'request_accounts', approval: 'people_team' },
      status: 'pending',
      note: 'Feito antes: Slack. Falta: Alias.',
    })
    const meetings = stepDefinition('first_week', {
      action: 'schedule_meetings',
      meetings: [{ key: 'ceo', title: 'CEO', day: 1, time: '10:00', minutes: 60, with: 'ceo' }],
    })
    expect(importedStep(meetings, { done: [], open: ['Convite com o CEO'] }, null, keep)).toMatchObject({
      definition: { owner: 'people_team', action: null, approval: null, meetings: [] },
      status: 'pending',
    })
    const unapproved = stepDefinition('accounts', { action: 'request_accounts', approval: null })
    expect(importedStep(unapproved, { done: ['Slack'], open: [] }, null, keep)).toMatchObject({
      definition: { owner: 'people_team', action: null },
      status: 'done',
      note: 'Feito antes: Slack.',
    })
  })
})

describe('plan prompt', () => {
  it('lists each template step with owner, approval and day, and the lessons', () => {
    const prompt = planPrompt({
      kind: 'offboarding',
      title: 'Desligamento',
      text: 'Fim do contrato',
      subject: 'name Davi',
      candidates: [
        {
          id: 't1',
          name: 'Sem justa causa',
          definition: {
            ...blankDefinition(),
            steps: [
              stepDefinition('talk', { owner: 'leader', action: null, approval: 'people_team', day: 1 }),
            ],
          },
        },
      ],
      lessons: ['Ask the leader for the room'],
    })
    expect(prompt).toContain('- talk: talk; owner leader; approved by people_team; day 1 at the latest')
    expect(prompt).toContain('- Ask the leader for the room')
  })
})

describe('request board over MCP', () => {
  it('is off without settings and refuses a plain http address', () => {
    expect(loadRequestBoardConfig({})).toBeUndefined()
    expect(() =>
      loadRequestBoardConfig({
        REQUEST_BOARD_MCP_URL: 'http://board.example.com/mcp',
        REQUEST_BOARD_TOKEN: 'x'.repeat(20),
      }),
    ).toThrow()
  })

  it('opens a card, writes an internal note and closes it with tool calls', async () => {
    const calls: {
      auth: string | null
      body: { method: string; params: { name: string; arguments: unknown } }
    }[] = []
    const fakeFetch = (async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body))
      calls.push({ auth: new Headers(init.headers).get('authorization'), body })
      const text = body.params.name === 'create_request' ? JSON.stringify({ id: 'GEN-7' }) : '{}'
      return new Response(
        JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text }] } }),
      )
    }) as typeof fetch
    const board = createMcpRequestBoard(
      { url: 'https://board.example.com/mcp', token: 't'.repeat(20) },
      { fetch: fakeFetch },
    )
    expect(await board.open({ board: 'people', title: 'Admissão · Rui', description: 'Plano' })).toEqual({
      id: 'GEN-7',
    })
    await board.note('GEN-7', 'Plano aprovado.')
    await board.close('GEN-7', 'resolved')
    expect(calls.map((call) => [call.body.method, call.body.params.name])).toEqual([
      ['tools/call', 'create_request'],
      ['tools/call', 'comment_request'],
      ['tools/call', 'update_request_status'],
    ])
    expect(calls[0]?.auth).toBe(`Bearer ${'t'.repeat(20)}`)
    expect(calls[1]?.body.params.arguments).toEqual({ id: 'GEN-7', text: 'Plano aprovado.', internal: true })
  })

  it('fails loudly when the board answers with a tool error', async () => {
    const fakeFetch = (async () =>
      new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: { isError: true, content: [{ type: 'text', text: 'no board' }] },
        }),
      )) as unknown as typeof fetch
    const board = createMcpRequestBoard(
      { url: 'https://board.example.com/mcp', token: 't'.repeat(20) },
      { fetch: fakeFetch },
    )
    await expect(board.open({ board: 'x', title: 'y', description: 'z' })).rejects.toThrow('no board')
  })
})
