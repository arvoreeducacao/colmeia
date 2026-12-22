import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { RequestView, StepView } from '../admission/api.js'
import type { Mailbox } from '../recruiting/api/schemas.js'
import type { OffboardingDetails, RegisteredAsk } from './api.js'
import { cancelWarnings, ExitActions } from './exit-actions.js'
import { ExitEmailView, senderState } from './exit-email-page.js'
import {
  currentExitPhase,
  exitEmailRoute,
  exitPhaseDates,
  exitPhaseOf,
  talkIsSettled,
  waitingInExit,
} from './exit-journey.js'
import { type OffboardingData, OffboardingView } from './offboarding-page.js'

const today = '2027-01-12'
const lastDay = '2027-01-22'
const leaver = '7d1f6a52-3c8e-4b6a-9f2d-1a2b3c4d5e61'
const leader = '7d1f6a52-3c8e-4b6a-9f2d-1a2b3c4d5e60'

function stepOf(action: string, patch: Partial<StepView> = {}, day = 0): StepView {
  return {
    key: action,
    position: 1,
    owner: 'agent',
    approval: null,
    status: 'pending',
    dueDate: lastDay,
    note: null,
    output: null,
    canAct: false,
    canDecide: false,
    ...patch,
    definition: {
      key: action,
      name: action === 'draft_email' ? 'E-mail da rescisão' : action,
      detail: action === 'draft_email' ? 'Prazo da rescisão' : null,
      day,
      until: true,
      owner: 'agent',
      action,
      prepares: null,
      approval: null,
      collects: [],
      meetings: [],
    },
  }
}

const cutoff = (state: 'done' | 'manual') => ({
  confirmedAt: '2027-01-12T18:00:00Z',
  confirmedBy: leader,
  confirmedByName: 'Renata Prado',
  lines: [{ system: 'google', at: '2027-01-12T18:00:00Z', state }],
})

const talk = (patch: Partial<StepView> = {}, output: Record<string, unknown> = {}) =>
  stepOf('prepare_conversation', { ...patch, output: { lastDay, points: [], ...output } })

const email = (patch: Partial<StepView> = {}, output: Record<string, unknown> | null = null) =>
  stepOf('draft_email', { approval: 'people_team', ...patch, output }, -3)

const ready = { draft: 'Oi, Lucas! O pagamento sai até 01/02/2027.' }
const waitingForMe = (output: Record<string, unknown> = ready) =>
  email({ status: 'awaiting_approval', canDecide: true }, output)

const ask = (patch: Partial<RegisteredAsk> = {}): RegisteredAsk => ({
  own: true,
  byName: 'Lucas Andrade',
  askedAt: '2027-01-11T12:00:00Z',
  lastDay,
  reason: null,
  comment: null,
  cancelledAt: null,
  ...patch,
})

function dataOf(
  steps: StepView[],
  options: {
    requestedBy?: string
    details?: Partial<OffboardingDetails> | null
    request?: Partial<RequestView['request']>
    canDecidePlan?: boolean
  } = {},
): OffboardingData {
  const details: OffboardingDetails = {
    requestId: 'r1',
    person: { id: leaver, name: 'Lucas Andrade' },
    exitType: 'Pedido de demissão',
    lastDay,
    notice: { kind: 'worked', days: 30 },
    approved: true,
    payBy: '2027-02-01',
    severance: [],
    adjust: null,
    maxWorkedNotice: 30,
    asks: [],
    contact: {
      email: 'lucas@example.org',
      source: 'person',
      confirmedAt: '2027-01-11T12:00:00Z',
      confirmedByName: 'Lucas Andrade',
    },
    ...options.details,
  }
  return {
    view: {
      request: {
        id: 'r1',
        kind: 'offboarding',
        title: 'Desligamento · Lucas Andrade',
        personId: leaver,
        requestedBy: options.requestedBy ?? leader,
        status: 'running',
        anchorDate: lastDay,
        error: null,
        createdAt: '2027-01-02T12:00:00Z',
        closedAt: null,
        waitingOn: [],
        waitingSteps: [],
        ...options.request,
      },
      template: { id: 't1', name: 'Desligamento', version: 1 },
      steps,
      canDecidePlan: options.canDecidePlan,
    },
    details: options.details === null ? null : details,
  }
}

const noop = () => undefined

const pageOf = (data: OffboardingData, phase: string | null = null, peopleTeam = true) =>
  renderToStaticMarkup(
    <MemoryRouter initialEntries={[phase ? `/?phase=${phase}` : '/']}>
      <OffboardingView data={data} today={today} peopleTeam={peopleTeam} onChanged={noop} />
    </MemoryRouter>,
  )

const connected: Mailbox = {
  available: true,
  connected: true,
  email: 'helena@example.com',
  connectedAt: '2027-01-01T12:00:00Z',
  needsReconnect: false,
}
const notConnected: Mailbox = { ...connected, connected: false, email: null, connectedAt: null }

const letterOf = (
  step: StepView,
  options: { mailbox?: Mailbox | null; details?: Partial<OffboardingDetails>; runs?: boolean } = {},
) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <ExitEmailView
        data={dataOf([step], { details: options.details })}
        step={step}
        mailbox={options.mailbox === undefined ? connected : options.mailbox}
        today={today}
        runs={options.runs ?? true}
        onChanged={noop}
        onConnect={noop}
      />
    </MemoryRouter>,
  )

const buttonOf = (html: string, label: string) =>
  html.match(/<button[^>]*>[^<]*<\/button>/g)?.find((button) => button.includes(`>${label}<`))

describe('phases of the exit', () => {
  it('splits the steps by the talk and the last day', () => {
    expect(exitPhaseOf(stepOf('draft_exit'))).toBe('talk')
    expect(exitPhaseOf(talk())).toBe('talk')
    expect(exitPhaseOf(email())).toBe('last_day')
    expect(exitPhaseOf(stepOf('end_contract'))).toBe('last_day')
    expect(exitPhaseOf(stepOf('prepare_severance', {}, 10))).toBe('after')
  })

  it('opens where the work is', () => {
    expect(currentExitPhase([talk({ status: 'waiting' })], lastDay, today)).toBe('talk')
    expect(currentExitPhase([talk({ status: 'done' })], lastDay, today)).toBe('last_day')
    expect(currentExitPhase([talk({ status: 'skipped' })], lastDay, '2027-01-23')).toBe('after')
  })

  it('stays on the talk while an account or a choice after it is open', () => {
    const byHand = [talk({ status: 'done' }, { cutoff: cutoff('manual') })]
    expect(talkIsSettled(byHand, true)).toBe(false)
    const closed = [talk({ status: 'done' }, { cutoff: cutoff('done') })]
    expect(talkIsSettled(closed, true)).toBe(true)
    expect(talkIsSettled(closed, false)).toBe(false)
    const mail = {
      to: null,
      toName: null,
      askedAt: '2027-01-12T18:00:00Z',
      askedBy: leader,
      askedByName: 'Renata Prado',
      state: 'asked',
    }
    expect(talkIsSettled([talk({ status: 'done' }, { cutoff: cutoff('done'), mail })], false)).toBe(true)
  })

  it('dates each phase, and says when the day is only expected', () => {
    const dates = exitPhaseDates([talk({ status: 'waiting' }), stepOf('prepare_severance')], lastDay)
    expect(dates.talk).toBe('ainda não confirmada')
    expect(dates.last_day).toBe('até 22 de janeiro')
    expect(dates.after).toBe('rescisão até 1 de fevereiro')
    expect(exitPhaseDates([talk()], lastDay).after).toBe('depois de 22 de janeiro')
    expect(exitPhaseDates([], null, lastDay).last_day).toBe('previsto para 22 de janeiro')
    expect(exitPhaseDates([], null)).toEqual({
      talk: 'pedido em análise',
      last_day: 'sem data',
      after: 'sem data',
    })
    expect(exitPhaseDates([talk({ status: 'done' }, { cutoff: cutoff('done') })], lastDay).talk).toBe(
      'feita em 12 de janeiro',
    )
  })

  it('counts only what waits for who is reading', () => {
    const steps = [waitingForMe(), email({ status: 'awaiting_approval' }, ready)]
    expect(waitingInExit(steps, 'last_day')).toBe(1)
    expect(waitingInExit(steps, 'talk')).toBe(0)
  })
})

describe('e-mails on the exit page', () => {
  it('lists each e-mail with a link to read it', () => {
    const html = pageOf(dataOf([talk({ status: 'done' }), waitingForMe()]), 'last_day')
    expect(html).toContain('E-mails para Lucas')
    expect(html).toContain(`href="${exitEmailRoute('r1', 'draft_email')}"`)
    expect(html).toContain('Espera a sua leitura')
    expect(html).toContain('1 espera você')
  })

  it('says the e-mail waits for the talk only when the person does not know yet', () => {
    const steps = [talk({ status: 'waiting' }), email()]
    const waits = 'Sai depois da conversa de desligamento confirmada.'
    expect(pageOf(dataOf(steps), 'last_day')).toContain(waits)
    expect(pageOf(dataOf(steps, { requestedBy: leaver }), 'last_day')).not.toContain(waits)
  })

  it('keeps the e-mails and the personal address from who has no access to the details', () => {
    const html = pageOf(
      dataOf([talk({ status: 'done' }), waitingForMe()], { details: null }),
      'last_day',
      false,
    )
    expect(html).not.toContain('E-mails para')
    expect(html).not.toContain('lucas@example.org')
  })
})

describe('reading one exit e-mail', () => {
  it('approves from the connected mailbox and says who sends it to whom', () => {
    const html = letterOf(waitingForMe())
    expect(html).toContain('Os próximos passos da sua saída')
    expect(buttonOf(html, 'Aprovar o envio')).not.toContain('disabled')
    expect(html).toContain('lucas@example.org')
    expect(html).toContain('helena@example.com. As respostas chegam na sua caixa.')
    expect(html).not.toContain('Texto da IA')
  })

  it('opens the text for editing while something is still to fill', () => {
    const html = letterOf(waitingForMe({ draft: 'Exame demissional: [cole aqui a clínica]' }))
    expect(html).toContain('<textarea')
    expect(html).toContain('<mark>[cole aqui a clínica]</mark>')
    expect(html).toContain('Troque o trecho entre colchetes antes de aprovar.')
    expect(html).not.toContain('Texto da IA')
  })

  it('does not send while the personal e-mail is not confirmed', () => {
    const contact = {
      email: 'lucas@example.org',
      source: 'admission',
      confirmedAt: null,
      confirmedByName: null,
    }
    const html = letterOf(waitingForMe(), { details: { contact: contact as OffboardingDetails['contact'] } })
    expect(html).toContain('Confirme o e-mail pessoal de Lucas para aprovar o envio.')
    expect(buttonOf(html, 'Aprovar o envio')).toContain('disabled')
    expect(html).not.toContain('Já mandei à mão')
  })

  it('offers the connection or the hand when the mailbox cannot send', () => {
    const first = letterOf(waitingForMe(), { mailbox: notConnected })
    expect(first).toContain('Conectar meu Gmail')
    expect(first).toContain('Já mandei à mão')
    expect(first).not.toContain('Aprovar o envio')
    const off = letterOf(waitingForMe(), { mailbox: { ...notConnected, available: false } })
    expect(off).toContain('Copiar o texto')
    expect(off).not.toContain('Conectar meu Gmail')
  })

  it('lets the people team send again what did not leave', () => {
    const html = letterOf(email({ status: 'waiting' }, { ...ready, approvedAt: null }))
    expect(html).toContain('Não saiu para Lucas.')
    expect(html).toContain('Mandar de novo')
    expect(letterOf(email({ status: 'waiting' }, ready), { runs: false })).not.toContain('Mandar de novo')
  })

  it('shows payroll where the e-mail stands, with no button', () => {
    const waiting = email({ status: 'awaiting_approval' }, ready)
    const list = pageOf(dataOf([talk({ status: 'done' }), waiting]), 'last_day', false)
    expect(list).toContain('E-mails para Lucas')
    expect(list).toContain(`href="${exitEmailRoute('r1', 'draft_email')}"`)
    expect(list).toContain('Espera')
    expect(list).not.toContain('Espera a sua leitura')
    expect(letterOf(waiting, { runs: false })).not.toContain('<button')
  })

  it('has no action once it was sent', () => {
    const html = letterOf(email({ status: 'done' }, { ...ready, sentAt: '2027-01-12T18:00:00Z' }))
    expect(html).toContain('Enviado para Lucas')
    expect(html).not.toContain('<button')
  })

  it('reads the state of the mailbox', () => {
    expect(senderState(connected)).toBe('ready')
    expect(senderState(null)).toBe('ready')
    expect(senderState(notConnected)).toBe('connect')
    expect(senderState({ ...connected, needsReconnect: true })).toBe('reconnect')
    expect(senderState({ ...notConnected, available: false })).toBe('off')
  })
})

describe('deciding on the exit page', () => {
  const actionsOf = (data: OffboardingData, canCancel: boolean) =>
    renderToStaticMarkup(
      <ExitActions
        view={data.view}
        details={data.details}
        name="Lucas"
        canCancel={canCancel}
        onChanged={noop}
      />,
    )

  it('approves the plan only for who decides it', () => {
    const plan = { request: { status: 'awaiting_plan_approval' as const } }
    expect(actionsOf(dataOf([], { ...plan, canDecidePlan: true }), true)).toContain('Aprovar o pedido')
    expect(actionsOf(dataOf([], plan), false)).toBe('')
  })

  it('warns what a cancellation does not undo', () => {
    const steps = [
      talk({ status: 'done' }, { cutoff: cutoff('done') }),
      email({ status: 'done' }, { ...ready, sentAt: '2027-01-12T18:00:00Z' }),
    ]
    const warned = cancelWarnings({ steps }, { asks: [ask()] }, 'Lucas')
    expect(warned).toHaveLength(3)
    expect(warned[0]).toContain('Reative à mão.')
    expect(warned[1]).toBe('Lucas já recebeu e-mail sobre a saída.')
    expect(
      cancelWarnings({ steps: [] }, { asks: [ask({ cancelledAt: '2027-01-12T18:00:00Z' })] }, 'Lucas'),
    ).toEqual([])
  })
})

describe('the record of the exit talk in the steps', () => {
  const record = (patch: Partial<StepView>) =>
    stepOf('record_exit_talk', { owner: 'people_team', ...patch }, -1)
  const waiting = record({ status: 'waiting', canAct: true })
  const done = record({ status: 'done', note: 'A conversa aconteceu em 20/01, com Helena.' })

  it('opens the page of the talk for whoever records or reads it', () => {
    const html = pageOf(dataOf([waiting]), 'last_day')
    expect(html).toContain('href="/offboardings/r1/talk"')
    expect(html).toContain('Registrar a conversa')
    expect(html).not.toContain('Marcar como feito')
    expect(pageOf(dataOf([done]), 'last_day')).toContain('Ler a conversa')
  })

  it('tells the leader only that the talk happened', () => {
    const html = pageOf(dataOf([done], { details: null }), 'last_day', false)
    expect(html).toContain('A conversa aconteceu em 20/01, com Helena.')
    expect(html).not.toContain('/offboardings/r1/talk')
  })
})
