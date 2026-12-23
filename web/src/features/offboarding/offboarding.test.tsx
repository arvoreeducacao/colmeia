import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { OUTSIDE_IMPORT } from '../../../../src/flows/model.js'
import type { CutLine, ExitApproval, LeaverFiles, MailRoute } from '../../../../src/offboarding/model.js'
import type { RequestView, StepView } from '../admission/api.js'
import type { FilesOfLeaver, OffboardingDetails } from './api.js'
import { ConfirmConversation, cutoffMoves, cutoffOf, cutPlanOf, informNote, lineText } from './cutoff.js'
import { type ExitPhase, exitPhases } from './exit-journey.js'
import { feature } from './feature.js'
import { LeaverFilesView, startsMarked, whenUsed, whoUses } from './files-page.js'
import { ChooseReceiver, receiverOptions } from './mail-route.js'
import { type OffboardingData, OffboardingView } from './offboarding-page.js'
import { type SeveranceActions, SeverancePanel } from './severance-panel.js'
import { daysUntil, firstName, leavingTitle, noticeLabel, noticeTotal, payByWhen, splitHint } from './view.js'

const today = '2027-01-12'

function severanceStep(status: StepView['status'], note: string | null = null): StepView {
  return {
    key: 'severance',
    position: 9,
    definition: {
      key: 'severance',
      name: 'Rescisão para o DP validar',
      detail: 'Pagamento em até 10 dias depois do último dia',
      day: 10,
      until: false,
      owner: 'agent',
      action: 'prepare_severance',
      prepares: null,
      approval: 'payroll',
      collects: [],
      meetings: [],
    },
    owner: 'agent',
    approval: 'payroll',
    status,
    dueDate: '2027-01-26',
    note,
    output: null,
    canAct: false,
    canDecide: status === 'awaiting_approval',
  }
}

function details(patch: Partial<OffboardingDetails> = {}): OffboardingDetails {
  return {
    requestId: 'r1',
    person: { id: 'p1', name: 'Lucas Andrade' },
    exitType: 'Sem justa causa',
    lastDay: '2027-01-16',
    notice: { kind: 'worked', days: 30 },
    approved: true,
    payBy: '2027-01-26',
    severance: ['Saldo de salário', 'Férias vencidas e proporcionais com 1/3'],
    adjust: null,
    maxWorkedNotice: 30,
    asks: [],
    contact: null,
    ...patch,
  }
}

const actions = (): SeveranceActions => ({
  validate: vi.fn(async () => null),
  askAdjust: vi.fn(async () => null),
  correct: vi.fn(async () => null),
})

function panel(
  step: StepView,
  d: OffboardingDetails,
  extra: Partial<Parameters<typeof SeverancePanel>[0]> = {},
) {
  return renderToStaticMarkup(
    <SeverancePanel
      step={step}
      details={d}
      today={today}
      peopleTeam={false}
      actions={actions()}
      onChanged={() => undefined}
      {...extra}
    />,
  )
}

describe('offboarding view helpers', () => {
  it('counts days and titles who leaves', () => {
    expect(daysUntil(today, '2027-01-19')).toBe(7)
    expect(leavingTitle('Lucas', today, today)).toBe('Lucas sai hoje')
    expect(leavingTitle('Lucas', '2027-01-16', today)).toMatch(/^Lucas sai em /)
    expect(leavingTitle('Lucas', '2027-01-02', today)).toMatch(/^Lucas saiu em /)
    expect(leavingTitle('Lucas', null, today)).toBe('Lucas ainda sem último dia')
    const leader = { own: false, lastDay: '2027-01-29', cancelledAt: null }
    const own = { own: true, lastDay: '2027-01-21', cancelledAt: null }
    expect(leavingTitle('Lucas', null, today, [leader])).toMatch(/^Lucas tem saída prevista para 29/)
    expect(leavingTitle('Lucas', null, today, [leader, own])).toMatch(/^Lucas quer sair em 21/)
    const dropped = { ...own, cancelledAt: '2027-01-02T12:00:00.000Z' }
    expect(leavingTitle('Lucas', null, today, [dropped])).toBe('Lucas ainda sem último dia')
    expect(leavingTitle('Lucas', '2027-01-16', today, [own])).toMatch(/^Lucas sai em 16/)
    expect(payByWhen('2027-01-19', today)).toEqual({ when: 'em 7 dias', late: false })
    expect(payByWhen('2027-01-13', today)).toEqual({ when: 'amanhã', late: false })
    expect(payByWhen('2027-01-02', today)).toEqual({ when: 'já passou', late: true })
    expect(firstName('  Lucas Andrade ')).toBe('Lucas')
    expect(noticeLabel({ kind: 'worked', days: 30, paidDays: 12 })).toBe(
      '30 dias trabalhados e 12 indenizados',
    )
    expect(noticeLabel({ kind: 'worked', days: 30 })).toBe('Trabalhado, 30 dias')
    expect(noticeTotal({ kind: 'worked', days: 30, paidDays: 12 })).toBe(42)
    expect(splitHint(42, 30)).toBe('30 trabalhados e 12 indenizados')
    expect(splitHint(20, 30)).toBe('20 trabalhados')
  })
})

describe('severance panel', () => {
  it('shows the AI draft with its basis while it waits for the payroll', () => {
    const html = panel(severanceStep('awaiting_approval'), details())
    expect(html).toContain('is-draft')
    expect(html).toContain('Escrita pela IA')
    expect(html).toContain('Com base em: CLT')
    expect(html).toContain('Saldo de salário')
    expect(html).toContain('Validar a rescisão')
    expect(html).toContain('Pedir ajuste')
  })

  it('asks for confirmation in place, without a dialog', () => {
    const html = panel(severanceStep('awaiting_approval'), details(), { initialMode: 'confirming' })
    expect(html).toContain('Validar a rescisão de Lucas, com pagamento até')
    expect(html).toContain('Confirmar')
    expect(html).not.toContain('role="dialog"')
  })

  it('keeps the send button enabled in the adjust form', () => {
    const html = panel(severanceStep('awaiting_approval'), details(), { initialMode: 'adjusting' })
    expect(html).toContain('Mandar para Gente')
    expect(html).not.toMatch(/<button[^>]*disabled[^>]*>Mandar para Gente/)
  })

  it('drops the draft wash once validated', () => {
    const html = panel(severanceStep('done'), details())
    expect(html).not.toContain('is-draft')
    expect(html).not.toContain('Validar a rescisão')
  })

  it('shows the asked adjustment and lets the people team fix the exit', () => {
    const asked = details({ adjust: 'O aviso foi indenizado.' })
    const payroll = panel(severanceStep('waiting'), asked)
    expect(payroll).toContain('O aviso foi indenizado.')
    expect(payroll).not.toContain('Salvar e refazer a lista')
    const people = panel(severanceStep('waiting'), asked, { peopleTeam: true })
    expect(people).toContain('Salvar e refazer a lista')
    const split = panel(
      severanceStep('waiting'),
      details({ adjust: 'Confira o aviso.', notice: { kind: 'worked', days: 30, paidDays: 12 } }),
      { peopleTeam: true },
    )
    expect(split).toContain('value="42"')
    expect(split).toContain('30 trabalhados e 12 indenizados')
  })
})

function data(step: StepView, d: OffboardingDetails | null = details()): OffboardingData {
  const view: RequestView = {
    request: {
      id: 'r1',
      kind: 'offboarding',
      title: 'Desligamento · Lucas Andrade',
      personId: 'p1',
      status: 'running',
      anchorDate: '2027-01-16',
      error: null,
      createdAt: '2027-01-02T12:00:00Z',
      closedAt: null,
      waitingOn: [],
      waitingSteps: [],
    },
    template: { id: 't1', name: 'Desligamento', version: 1 },
    steps: [step],
  }
  return { view, details: d }
}

function pageAt(d: OffboardingData, peopleTeam = false, phase: ExitPhase | null = null) {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[phase ? `/?phase=${phase}` : '/']}>
      <OffboardingView
        data={d}
        today={today}
        peopleTeam={peopleTeam}
        onChanged={() => undefined}
        actionsFor={() => actions()}
      />
    </MemoryRouter>,
  )
}

const page = (d: OffboardingData, peopleTeam = false) =>
  exitPhases.map((phase) => pageAt(d, peopleTeam, phase)).join('')

describe('offboarding page', () => {
  it('shows the payroll the severance', () => {
    const html = page(data(severanceStep('awaiting_approval')))
    expect(html).toContain('Lucas Andrade sai em')
    expect(html).toContain('DP valida')
    expect(html).toContain('Validar a rescisão')
    expect(html).toContain('href="/offboardings"')
  })

  it('tells only who does not read the ask that the reason stays with the people team', () => {
    const step = severanceStep('awaiting_approval')
    expect(page(data(step))).not.toContain('O motivo da saída fica com Gente.')
    expect(page(data(step), true)).not.toContain('O motivo da saída fica com Gente.')
    const leader = page(data(step, null))
    expect(leader).toContain('O motivo da saída fica com Gente.')
    expect(leader).not.toContain('O pedido')
  })

  it('falls back to the step note when there are no details', () => {
    const html = page(data(severanceStep('pending', 'Espera o último dia.'), null))
    expect(html).toContain('Espera o último dia.')
    expect(html).not.toContain('Escrita pela IA')
  })

  it('says a skipped step is outside the plan of this offboarding, not of an admission', () => {
    const skipped = severanceStep('skipped', OUTSIDE_IMPORT)
    const html = page(data({ ...skipped, definition: { ...skipped.definition, action: 'send_email' } }, null))
    expect(html).toContain('Fora do plano deste desligamento.')
    expect(html).not.toContain('admissão')
  })

  it('lists the tech bot result per system under the end of the contract', () => {
    const waiting = severanceStep('waiting', 'Vínculo encerrado.')
    const end = {
      ...waiting,
      definition: { ...waiting.definition, action: 'end_contract' },
      output: {
        offboardedOn: '2027-01-29',
        pending: [],
        techBot: [
          { system: 'GitHub', state: 'revoked' },
          { system: 'Pritunl', state: 'not_checked' },
        ],
      },
    }
    const html = page(data(end, null))
    expect(html).toContain('Sistemas da engenharia, pelo bot de saída')
    expect(html).toContain('<dt>GitHub</dt><dd>revogado</dd>')
    expect(html).toContain('<dt>Pritunl</dt><dd>não conferido</dd>')
    const other = page(data({ ...end, definition: { ...end.definition, action: 'send_email' } }, null))
    expect(other).not.toContain('pelo bot de saída')
  })

  it('registers the routes and the nav slot', () => {
    expect(feature.routes.map((route) => route.path)).toEqual([
      'offboardings',
      'offboardings/numbers',
      'offboardings/settings',
      'offboardings/settings/old-reasons',
      'offboardings/:requestId',
      'offboardings/:requestId/emails/:stepKey',
      'offboardings/:requestId/talk',
      'offboardings/:requestId/files',
    ])
    expect(feature.nav?.[0]?.slot).toBe('offboardings')
  })
})

const talkedAt = new Date('2027-01-12T18:00:00Z')
const minutes = (count: number) => new Date(talkedAt.getTime() + count * 60_000)

function line(system: CutLine['system'], state: CutLine['state'], patch: Partial<CutLine> = {}): CutLine {
  const at = (system === 'google' ? talkedAt : minutes(60)).toISOString()
  return {
    system,
    at,
    state,
    attempts: 0,
    nextAt: null,
    reason: null,
    doneAt: null,
    doneBy: null,
    wait: null,
    ...patch,
  }
}

function stepOf(action: string, patch: Partial<StepView> = {}): StepView {
  const base = severanceStep('waiting')
  return {
    ...base,
    key: action,
    approval: null,
    canDecide: false,
    ...patch,
    definition: { ...base.definition, key: action, name: action, detail: null, approval: null, action },
  }
}

function departure(options: {
  lines?: CutLine[]
  notice?: 'paid' | 'worked'
  lastDay?: string
  extra?: StepView[]
  canAct?: boolean
  mail?: MailRoute
  files?: LeaverFiles
  approval?: ExitApproval['status']
  stopped?: boolean
  link?: string
}): OffboardingData {
  const lastDay = options.lastDay ?? today
  const exit = stepOf('draft_exit', {
    status: 'done',
    output: {
      lastDay,
      notice: { kind: options.notice ?? 'paid', days: 30 },
      fields: ['exit_type'],
      approvedBy: null,
      immediate: false,
    },
  })
  const talk = stepOf('prepare_conversation', {
    status: options.lines ? 'done' : 'waiting',
    canAct: options.canAct ?? !options.lines,
    note: 'Com a liderança',
    output: {
      lastDay,
      points: [],
      cutoff: options.lines
        ? {
            confirmedAt: talkedAt.toISOString(),
            confirmedBy: '7d1f6a52-3c8e-4b6a-9f2d-1a2b3c4d5e60',
            confirmedByName: 'Renata Prado',
            lines: options.lines,
          }
        : null,
      mail: options.mail ?? null,
      files: options.files ?? null,
      approval: options.approval
        ? {
            status: options.approval,
            mailTo: options.mail?.to ?? null,
            askedAt: talkedAt.toISOString(),
            approvedAt: null,
            lastDay,
            suspendNow: false,
            renewals: options.stopped ? 2 : 0,
            stoppedAt: options.stopped ? talkedAt.toISOString() : null,
            link: options.link ?? null,
          }
        : null,
    },
  })
  const base = data(exit)
  return { ...base, view: { ...base.view, steps: [exit, talk, ...(options.extra ?? [])] } }
}

describe('closing the accounts after the conversation', () => {
  const failed = line('google', 'failed', {
    reason: 'O Google não respondeu.',
    nextAt: minutes(5).toISOString(),
  })

  it('says what the confirmation does before it is pressed', () => {
    const now = page(departure({}))
    expect(now).toContain('o e-mail de Lucas é suspenso na hora')
    expect(now).toContain('O roteiro está no seu Slack.')
    expect(now).toContain('A conversa aconteceu')
    expect(now).not.toContain('Com a liderança')
    const later = page(departure({ notice: 'worked', lastDay: '2027-01-20' }), true)
    expect(later).toContain('o e-mail só é suspenso às 18h desse dia')
    expect(later).toContain('O roteiro está no Slack da liderança.')
  })

  it('offers no confirmation to who cannot act', () => {
    expect(page(departure({ canAct: false }))).not.toContain('A conversa aconteceu')
  })

  it('asks before suspending, with what happens to each account', () => {
    const steps = departure({}).view.steps
    const plan = cutPlanOf(steps, 'Lucas Andrade', today)
    const talk = steps[1]
    if (!plan || !talk) throw new Error('missing departure')
    const ask = (onLastDay: boolean) =>
      renderToStaticMarkup(
        <ConfirmConversation
          requestId="r1"
          step={talk}
          plan={{ ...plan, onLastDay }}
          assignee
          now={talkedAt}
          initialAsking
          onChanged={() => undefined}
        />,
      )
    expect(ask(false)).toContain('A conversa com Lucas já aconteceu?')
    expect(ask(false)).toContain('Sim, suspender o e-mail')
    expect(ask(false)).toContain('para as despedidas')
    expect(ask(true)).toContain('Sim, aconteceu')
    expect(ask(true)).not.toContain('Sim, suspender o e-mail')
  })

  it('gives the retry to the people team and only the news to the leader', () => {
    const open = departure({ lines: [failed, line('slack', 'pending')] })
    const people = page(open, true)
    expect(people).toContain('O e-mail ainda está aberto')
    expect(people).toContain('Tentar agora')
    expect(people).toContain('Já suspendi')
    const leader = page(open)
    expect(leader).toContain('O time de Gente já foi avisado.')
    expect(leader).not.toContain('Tentar agora')
  })

  it('asks the people team to close Slack by hand', () => {
    const manual = departure({ lines: [line('google', 'done'), line('slack', 'manual')] })
    expect(page(manual, true)).toContain('Encerre o Slack de Lucas')
    expect(page(manual, true)).toContain('Já encerrei')
    expect(page(manual)).toContain('O time de Gente está encerrando o Slack')
    expect(page(manual)).not.toContain('Já encerrei')
  })

  it('counts the time left on Slack', () => {
    const slack = line('slack', 'pending')
    expect(lineText(slack, minutes(18))).toContain('mais 42 minutos')
    expect(lineText(slack, minutes(59))).toContain('mais 1 minuto')
    expect(lineText(slack, minutes(61))).toBe('está sendo encerrado')
    expect(lineText(line('google', 'done', { doneAt: talkedAt.toISOString() }), minutes(5))).toMatch(
      /^suspenso às /,
    )
  })

  it('refreshes only while something is about to change', () => {
    const cutoff = (lines: CutLine[]) => cutoffOf(departure({ lines }).view.steps)
    expect(cutoffMoves(null, talkedAt)).toBe(false)
    expect(cutoffMoves(cutoff([line('google', 'done'), line('slack', 'pending')]), minutes(5))).toBe(true)
    expect(cutoffMoves(cutoff([line('google', 'done'), line('slack', 'done')]), minutes(90))).toBe(false)
    expect(cutoffMoves(cutoff([line('google', 'done'), line('slack', 'manual')]), minutes(90))).toBe(false)
  })

  it('tells until when the message still reaches the person', () => {
    const inform = stepOf('inform_person', { status: 'awaiting_approval' })
    const at = (state: CutLine['state']) =>
      cutoffOf(departure({ lines: [line('google', 'done'), line('slack', state)] }).view.steps)
    expect(informNote(inform, at('pending'), 'Lucas Andrade')).toContain('Lucas não lê mais o Slack')
    expect(informNote(inform, at('done'), 'Lucas Andrade')).toContain('já foi encerrado')
    expect(informNote(inform, null, 'Lucas Andrade')).toBeNull()
  })
})

describe('who gets the mail of who left', () => {
  const receiver = '7d1f6a52-3c8e-4b6a-9f2d-1a2b3c4d5e61'
  const leader = '7d1f6a52-3c8e-4b6a-9f2d-1a2b3c4d5e60'
  const lines = [line('google', 'done'), line('slack', 'done')]
  const route = (patch: Partial<MailRoute> = {}): MailRoute => ({
    to: receiver,
    toName: 'Téo Lins',
    askedAt: talkedAt.toISOString(),
    askedBy: leader,
    askedByName: 'Renata Prado',
    state: 'asked',
    confirmedAt: null,
    confirmedBy: null,
    doneAt: null,
    doneBy: null,
    attempts: 0,
    nextAt: null,
    reason: null,
    ...patch,
  })
  const access = (status: StepView['status']) =>
    stepOf('request_revoke', { status, canDecide: status === 'awaiting_approval', approval: 'people_team' })
  const screen = (options: {
    mail?: MailRoute
    approval?: ExitApproval['status']
    stopped?: boolean
    link?: string
    status?: StepView['status']
    people?: boolean
    canAct?: boolean
  }) =>
    page(
      departure({
        lines,
        mail: options.mail,
        approval: options.approval,
        stopped: options.stopped,
        link: options.link,
        canAct: options.canAct ?? true,
        extra: [access(options.status ?? 'awaiting_approval')],
      }),
      options.people ?? false,
    )

  it('asks the leader after the conversation, and nobody who cannot answer', () => {
    expect(screen({})).toContain('Alguém precisa receber os e-mails que chegarem para Lucas?')
    expect(screen({})).toContain('Ninguém precisa')
    expect(screen({ canAct: false })).not.toContain('Alguém precisa receber')
  })

  it('shows the leader where the request is', () => {
    expect(screen({ mail: route() })).toContain('Téo Lins recebe os e-mails de Lucas')
    expect(screen({ mail: route() })).toContain('Começa depois do ok do time de Gente.')
    expect(screen({ mail: route({ state: 'manual' }) })).not.toContain('Mudar')
    expect(screen({ mail: route({ to: null, toName: null }) })).toContain(
      'Ninguém recebe os e-mails de Lucas',
    )
  })

  it('confirms the mail together with the accesses', () => {
    const html = screen({ mail: route(), people: true })
    expect(html).toContain('Aprovar acessos e e-mails')
    expect(html).toContain('Escolha de Renata Prado')
    const unanswered = screen({ people: true })
    expect(unanswered).toContain('Renata Prado ainda não disse quem recebe os e-mails de Lucas')
    expect(unanswered).toContain('Aprovar os acessos')
  })

  it('lets the people team confirm later and finish by hand', () => {
    expect(screen({ mail: route(), people: true, status: 'done' })).toContain('>Confirmar<')
    const manual = screen({ mail: route({ state: 'manual' }), people: true, status: 'done' })
    expect(manual).toContain('Passe os e-mails de Lucas para Téo Lins')
    expect(manual).toContain('Já passei')
    const done = screen({
      mail: route({ state: 'done', doneAt: talkedAt.toISOString() }),
      people: true,
      status: 'done',
    })
    expect(done).toContain('Desde 12 de jan')
    expect(done).not.toContain('Mudar')
  })

  it('takes the people team to the page that confirms, only while the ok is missing', () => {
    const link = 'https://exits.example.com/exits/1'
    const ask = (approval: ExitApproval['status'], people: boolean) =>
      screen({ mail: route(), people, status: 'done', approval, link })
    expect(ask('waiting_ok', true)).toContain(`href="${link}"`)
    expect(ask('waiting_ok', true)).toContain('Abrir o pedido')
    expect(ask('waiting_ok', false)).not.toContain(link)
    for (const status of ['approved', 'refused', 'expired'] as const)
      expect(ask(status, true)).not.toContain(link)
    const old = screen({ mail: route(), people: true, status: 'done', approval: 'waiting_ok' })
    expect(old).not.toContain('Abrir o pedido')
  })

  it('leaves the confirmation to the ask in Slack while the exit service is on', () => {
    const waiting = screen({ mail: route(), people: true, status: 'done', approval: 'waiting_ok' })
    expect(waiting).toContain('Falta o ok do time de Gente')
    expect(waiting).not.toContain('>Confirmar<')
    expect(screen({ mail: route(), people: true, approval: 'waiting_ok' })).toContain('Aprovar os acessos')
    const moving = screen({ mail: route(), people: true, status: 'done', approval: 'approved' })
    expect(moving).toContain('A Colmeia está passando o endereço.')
    expect(moving).not.toContain('Falta o ok')
    const refused = screen({ mail: route(), people: true, status: 'done', approval: 'refused' })
    expect(refused).toContain('Pedir o ok de novo')
    expect(refused).toContain('>Confirmar<')
    expect(screen({ mail: route(), approval: 'expired' })).not.toContain('Pedir o ok de novo')
    const expired = screen({ mail: route(), people: true, status: 'done', approval: 'expired' })
    expect(expired).toContain('A Colmeia pede de novo sozinha, uma vez por dia.')
    const stopped = screen({
      mail: route(),
      people: true,
      status: 'done',
      approval: 'expired',
      stopped: true,
    })
    expect(stopped).toContain('A Colmeia pediu durante 3 dias e parou.')
    expect(stopped).toContain('Pedir o ok de novo')
    const slack = line('slack', 'pending')
    const asked = {
      mailTo: null,
      askedAt: talkedAt.toISOString(),
      approvedAt: null,
      lastDay: null,
      suspendNow: false,
      renewals: 0,
      stoppedAt: null,
      link: null,
    }
    const waits = 'espera o ok do time de Gente'
    expect(lineText(slack, minutes(61), { ...asked, status: 'waiting_ok' })).toBe(waits)
    expect(lineText(slack, minutes(61), { ...asked, status: 'expired' })).toBe(waits)
    const over = { ...asked, status: 'expired' as const, stoppedAt: talkedAt.toISOString() }
    expect(lineText(slack, minutes(61), over)).not.toBe(waits)
    const mail = (wait: CutLine['wait']) =>
      lineText(line('google', 'pending', { wait }), minutes(1), { ...asked, status: 'waiting_ok' })
    expect(mail({ toldAt: null, lateAt: null })).toBe(waits)
    expect(mail(null)).toBe('está sendo suspenso')
  })

  it('says that the e-mail waits for the ok, and how to go on after a refusal', () => {
    vi.useFakeTimers({ now: minutes(1), toFake: ['Date'] })
    const wait = { toldAt: talkedAt.toISOString(), lateAt: null }
    const shown = (patch: Partial<CutLine>, approval: ExitApproval['status']) =>
      page(
        departure({
          lines: [line('google', patch.state ?? 'pending', { wait, ...patch }), line('slack', 'pending')],
          approval,
        }),
        true,
      )
    const waiting = shown({}, 'waiting_ok')
    expect(waiting).toContain('espera o ok do time de Gente')
    expect(waiting).toContain(
      'Depois do ok, a Colmeia suspende o e-mail. O que for preciso fazer à mão aparece aqui.',
    )
    expect(waiting).not.toContain('O e-mail ainda está aberto')
    const refused = shown({ state: 'failed', reason: 'O time de Gente recusou o pedido.' }, 'refused')
    expect(refused).toContain('O e-mail ainda está aberto')
    expect(refused).toContain('Peça o ok de novo, ou suspenda no Google e marque aqui.')
    expect(refused).toContain('Abrir o Google')
    expect(refused).toContain('Pedir o ok de novo')
    expect(refused).not.toContain('Tentar agora')
    vi.useRealTimers()
  })

  it('offers everyone but who left, with the viewer first', () => {
    const people = [
      { id: 'p1', name: 'Lucas Andrade' },
      { id: 'p3', name: 'Zeca Melo' },
      { id: 'p2', name: 'Ana Rios' },
      { id: 'p4', name: 'Renata Prado' },
    ]
    expect(receiverOptions(people, 'p1', 'p4').map((option) => option.label)).toEqual([
      'Renata Prado (você)',
      'Ana Rios',
      'Zeca Melo',
    ])
    const html = renderToStaticMarkup(
      <ChooseReceiver
        requestId="r1"
        name="Lucas"
        leaverId="p1"
        viewerId="p4"
        peopleTeam={false}
        current={null}
        people={people}
        onChanged={() => undefined}
      />,
    )
    expect(html).toContain('Quem recebe')
  })
})

describe('what stays of the files of who left', () => {
  const now = new Date('2027-01-12T15:00:00Z')
  const row = (id: string, patch: Partial<FilesOfLeaver['rows'][number]> = {}) => ({
    id,
    title: `Arquivo ${id}`,
    type: 'document',
    lastUsedAt: '2027-01-12T12:00:00Z',
    people: ['Téo Lins', 'Ana Reis'],
    others: 0,
    suggested: false,
    kept: false,
    ...patch,
  })
  const files = (patch: Partial<FilesOfLeaver> = {}): FilesOfLeaver => ({
    name: 'Lucas Andrade',
    deletesFrom: '2027-02-11',
    suggestedBy: 'ai',
    rows: [row('a', { suggested: true }), row('b', { others: 6 }), row('c', { suggested: true })],
    folder: null,
    chosenAt: null,
    chosenByName: null,
    savedAt: null,
    canChange: true,
    ...patch,
  })
  const screen = (data: FilesOfLeaver) =>
    renderToStaticMarkup(
      <MemoryRouter>
        <LeaverFilesView data={data} now={now} onSave={async () => {}} />
      </MemoryRouter>,
    )

  it('starts from what the AI marked and says what happens to the rest', () => {
    const html = screen(files())
    expect(html).toContain('Outras pessoas usaram 3 arquivos nos últimos 6 meses. A IA marcou 2 para ficar.')
    expect(html).toContain('2 arquivos ficam com o time')
    expect(html).toContain('Os outros são apagados com a conta, a partir de 11 de fev')
    expect(html).toContain('Guardar 2 arquivos')
    expect(html).toContain('Nenhum precisa')
  })

  it('starts from the choice once it was made, and locks when the files are saved', () => {
    const chosen = files({
      rows: [row('a', { suggested: true }), row('b', { kept: true })],
      chosenAt: '2027-01-12T13:00:00Z',
      chosenByName: 'Renata Prado',
      folder: 'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMn',
    })
    expect([...startsMarked(chosen)]).toEqual(['b'])
    expect(screen(chosen)).toContain('Escolha de Renata Prado')
    const saved = screen({ ...chosen, savedAt: '2027-01-12T14:00:00Z', canChange: false })
    expect(saved).toContain('1 arquivo está na pasta do time')
    expect(saved).toContain('Abrir a pasta')
    expect(saved).not.toContain('Guardar 1 arquivo')
  })

  it('says who uses each file and when', () => {
    expect(whoUses(row('a'))).toBe('Téo Lins e Ana Reis')
    expect(whoUses(row('a', { others: 1 }))).toBe('Téo Lins, Ana Reis e mais 1 pessoa')
    expect(whoUses(row('a', { people: ['Téo Lins'] }))).toBe('Téo Lins')
    expect(whenUsed('2027-01-12T12:00:00Z', now)).toBe('usado hoje')
    expect(whenUsed('2027-01-11T12:00:00Z', now)).toBe('usado ontem')
    expect(whenUsed('2026-12-19T12:00:00Z', now)).toBe('usado em 19 de dez')
  })

  it('asks for a confirmation when nobody uses the files', () => {
    const html = screen(files({ rows: [] }))
    expect(html).toContain('Ninguém mais usou os arquivos de Lucas nos últimos 6 meses')
    expect(html).toContain('Nenhum precisa ficar')
  })

  const left = (patch: Partial<LeaverFiles> = {}): LeaverFiles => ({
    readAt: talkedAt.toISOString(),
    count: 14,
    suggested: ['a'],
    suggestedBy: 'ai',
    kept: [],
    folder: null,
    chosenAt: null,
    chosenBy: null,
    chosenByName: null,
    savedAt: null,
    savedBy: null,
    ...patch,
  })
  const onPage = (leftFiles: LeaverFiles, people = false) =>
    page(
      departure({
        lines: [line('google', 'done'), line('slack', 'done')],
        files: leftFiles,
        canAct: true,
        extra: [stepOf('request_revoke', { status: 'done', approval: 'people_team' })],
      }),
      people,
    )

  it('leads the leader to the list and tells the people team what to do by hand', () => {
    expect(onPage(left())).toContain('Outras pessoas usam 14 arquivos de Lucas')
    expect(onPage(left())).toContain('Escolher os arquivos')
    expect(onPage(left(), true)).toContain('Renata Prado ainda não escolheu os arquivos de Lucas')
    const chosen = left({
      kept: [{ id: 'a', title: 'Plano', type: 'document' }],
      folder: 'https://drive.google.com/drive/folders/1AbCdEfGhIjKlMn',
      chosenAt: talkedAt.toISOString(),
      chosenByName: 'Renata Prado',
    })
    expect(onPage(chosen)).toContain('1 arquivo de Lucas fica com o time')
    expect(onPage(chosen)).toContain('Mudar')
    expect(onPage(chosen, true)).toContain('Guarde 1 arquivo de Lucas na pasta do time')
    expect(onPage(chosen, true)).toContain('Já guardei')
    expect(onPage({ ...chosen, savedAt: talkedAt.toISOString() }, true)).toContain(
      '1 arquivo está na pasta do time',
    )
  })
})
