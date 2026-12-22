import type { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import { type FlowEngine, FlowError, localDate } from '../flows/engine.js'
import { addDays, type FlowRequest, type RequestSource } from '../flows/model.js'
import { type AskWords, type ExitAsk, type ExitAsks, isOwn } from './asks.js'
import { askedByLeaver } from './model.js'
import type { ExitReasons } from './reasons.js'
import type {
  ExitRegistration,
  ExitSettings,
  ExitSettingsPatch,
  OwnAskInput,
  OwnDoor,
  OwnExit,
  RegisterErrorCode,
} from './register-model.js'
import { reminderIsDue } from './reminder.js'

const PURPOSE = 'offboarding'
export const NOTICE_DAYS = 30
export const MAX_DAYS_AHEAD = 365

export class RegisterError extends Error {
  constructor(readonly code: RegisterErrorCode) {
    super(`exit register: ${code}`)
    this.name = 'RegisterError'
  }
}

export type OpenedExit = { request: FlowRequest; joined: boolean }

export type ExitRegisterDeps = {
  engine: FlowEngine
  core: CoreStore
  asks: ExitAsks
  reasons: ExitReasons
  authorize(viewer: Viewer, personId: string): Promise<unknown>
  peopleTeam?: () => Promise<string[]>
  notify?: (personId: string, text: string) => Promise<unknown>
  linkTo?: (requestId: string) => string
  asked?: () => void
  daysOff?: () => Promise<string[]>
  timeZone: string
  now?: () => Date
}

type OwnFlow = { request: FlowRequest; ask: ExitAsk | null }

const escapeText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const nameOf = (person: Pick<Person, 'name' | 'preferredName'>) => person.preferredName ?? person.name
const domainOf = (email: string) => email.slice(email.lastIndexOf('@') + 1).toLowerCase()
const longDate = (date: string) => date.split('-').reverse().join('/')

export const planIsWaiting = (request: Pick<FlowRequest, 'status'>) =>
  request.status === 'planning' || request.status === 'awaiting_plan_approval'

export class ExitRegister {
  constructor(private readonly deps: ExitRegisterDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  private today(): string {
    return localDate(this.now(), this.deps.timeZone)
  }

  get reasons(): ExitReasons {
    return this.deps.reasons
  }

  openAsks(request: FlowRequest): Promise<ExitAsk[]> {
    return request.personId ? this.deps.asks.openFor(request.id, request.personId) : Promise.resolve([])
  }

  expectedDays(viewer: Viewer): Promise<Record<string, string>> {
    if (!viewer.roles.some((role) => role === 'people_team' || role === 'payroll'))
      throw new FlowError('forbidden', 'only the people team and payroll read the expected days')
    return this.deps.asks.expectedDays()
  }

  async open(
    viewer: Viewer,
    input: {
      personId: string
      text: string
      source: RequestSource
      lastDay: string | null
      words: AskWords
    },
  ): Promise<OpenedExit> {
    const { engine, asks } = this.deps
    if (input.lastDay && input.lastDay < this.today()) throw new RegisterError('past_day')
    await this.deps.authorize(viewer, input.personId)
    const askId = await asks.add({
      ...input.words,
      personId: input.personId,
      askedBy: viewer.personId,
      lastDay: input.lastDay,
      askedAt: this.now(),
    })
    let request: FlowRequest
    try {
      request = await engine.startFromViewer(viewer, {
        kind: 'offboarding',
        text: input.text,
        personId: input.personId,
        source: input.source,
      })
      if (request.status === 'failed') throw new FlowError('no_template', 'no published offboarding template')
      await asks.attach(askId, request.id)
    } catch (error) {
      await asks.drop(askId)
      throw error
    }
    const joined = request.requestedBy !== viewer.personId
    if (joined) await this.tellJoined(viewer, input.personId, request)
    return { request, joined }
  }

  async door(personId: string): Promise<OwnDoor> {
    const [open, own] = await Promise.all([this.deps.asks.ownAsksOpen(), this.ownFlow(personId)])
    return { open, asked: own !== null }
  }

  async settings(viewer: Viewer): Promise<ExitSettings> {
    const { asks } = this.deps
    const [ownAsks, leadersReadReason] = await Promise.all([asks.ownAsksOpen(), asks.leadersReadReason()])
    return {
      ownAsks,
      leadersReadReason,
      canChange: viewer.roles.includes('people_team'),
    }
  }

  async changeSettings(viewer: Viewer, patch: ExitSettingsPatch): Promise<ExitSettings> {
    if (!viewer.roles.includes('people_team'))
      throw new FlowError('forbidden', 'only the people team changes the settings of the exits')
    const { asks } = this.deps
    if (patch.ownAsks !== undefined) await asks.openOwnAsks(patch.ownAsks, viewer.personId)
    if (patch.leadersReadReason !== undefined)
      await asks.shareReason(patch.leadersReadReason, viewer.personId)
    return this.settings(viewer)
  }

  async mine(viewer: Viewer): Promise<OwnExit> {
    const { core, reasons, asks } = this.deps
    const today = this.today()
    const [open, list, email, own] = await Promise.all([
      asks.ownAsksOpen(),
      reasons.open('person'),
      core.readField(viewer, viewer.personId, 'personal_email', PURPOSE),
      this.ownFlow(viewer.personId),
    ])
    const base = {
      open,
      today,
      suggestedLastDay: addDays(today, NOTICE_DAYS),
      latestLastDay: addDays(today, MAX_DAYS_AHEAD),
      reasons: list.map(({ id, name }) => ({ id, name })),
      email,
    }
    if (!own) return { ...base, ask: null }
    const reader = { personId: viewer.personId, purpose: PURPOSE }
    const [words, contact] = await Promise.all([
      own.ask ? asks.words(reader, own.request.id) : new Map<string, AskWords>(),
      own.ask ? asks.contact(reader, own.request.id) : null,
    ])
    const said = own.ask ? words.get(own.ask.id) : undefined
    const waiting = !askedByLeaver(own.request) || planIsWaiting(own.request)
    return {
      ...base,
      ask: {
        askedAt: own.ask?.askedAt ?? own.request.createdAt,
        lastDay: waiting ? (own.ask?.lastDay ?? null) : (own.request.anchorDate ?? own.ask?.lastDay ?? null),
        reason: said?.reason ?? null,
        comment: said?.comment ?? null,
        email: contact?.confirmedBy === viewer.personId ? contact.email : null,
        state: waiting ? 'waiting' : 'accepted',
        canCancel: waiting,
      },
    }
  }

  async ask(viewer: Viewer, input: OwnAskInput): Promise<OwnExit> {
    const { core, asks } = this.deps
    const { personId } = viewer
    const person = await core.getPerson(personId)
    if (!person) throw new FlowError('not_found', 'person not found')
    if (await this.ownFlow(personId)) throw new RegisterError('already_asked')
    if (!(await asks.ownAsksOpen())) throw new RegisterError('closed')
    if (input.lastDay > addDays(this.today(), MAX_DAYS_AHEAD))
      throw new FlowError('invalid_input', 'the last day is too far ahead')
    this.requirePersonalEmail(person, input.email)
    const reason = (await this.deps.reasons.open('person')).find((item) => item.id === input.reasonId)
    if (!reason) throw new RegisterError('unknown_reason')
    const { request, joined } = await this.open(viewer, {
      personId,
      text: `Pedido de demissão feito pela própria pessoa. Último dia desejado: ${longDate(input.lastDay)}.`,
      source: 'web',
      lastDay: input.lastDay,
      words: { reason: reason.name, comment: input.comment },
    })
    if (!joined) await core.writeField(personId, 'exit_reason', reason.name)
    await asks.confirmContact({
      requestId: request.id,
      personId,
      email: input.email,
      by: personId,
      at: this.now(),
    })
    this.deps.asked?.()
    return this.mine(viewer)
  }

  async remind(): Promise<number> {
    const { asks, engine, timeZone } = this.deps
    const waiting = await asks.waitingOwn()
    if (waiting.length === 0) return 0
    const now = this.now()
    const daysOff = (await this.deps.daysOff?.()) ?? []
    let sent = 0
    for (const ask of waiting) {
      if (!reminderIsDue(ask, now, timeZone, daysOff)) continue
      const request = await engine.requestOf(ask.requestId)
      if (!request?.personId || !planIsWaiting(request)) continue
      if (!(await asks.claimReminder(ask.id, this.today()))) continue
      const since = longDate(localDate(ask.askedAt, timeZone))
      await this.tellPeople(request.personId, request.id, ({ name }) => [
        `*O pedido de saída de ${name} ainda espera resposta*`,
        `${name} pediu em ${since}. Só o time de Gente e o DP sabem.`,
        askedByLeaver(request)
          ? 'A liderança só vê depois que o time de Gente aceitar.'
          : 'Já havia um desligamento aberto. Os dois estão na mesma página.',
      ])
      sent += 1
    }
    return sent
  }

  async cancel(viewer: Viewer): Promise<OwnExit> {
    const { engine, asks } = this.deps
    const own = await this.ownFlow(viewer.personId)
    if (!own) throw new FlowError('not_found', 'no open request')
    if (askedByLeaver(own.request)) {
      if (!planIsWaiting(own.request)) throw new RegisterError('handled')
      await engine.cancel(viewer, own.request.id, 'A própria pessoa cancelou o pedido.')
    }
    if (own.ask) await asks.cancel(own.ask.id, this.now())
    await this.tellPeople(viewer.personId, own.request.id, ({ name }) => [
      `*${name} cancelou o pedido de saída*`,
      askedByLeaver(own.request)
        ? 'O desligamento foi cancelado.'
        : 'O desligamento que já estava aberto continua.',
    ])
    return this.mine(viewer)
  }

  async registration(viewer: Viewer, request: FlowRequest, person: Person): Promise<ExitRegistration> {
    const { asks, core } = this.deps
    const reader = { personId: viewer.personId, purpose: PURPOSE }
    const [list, words, contact] = await Promise.all([
      asks.ofRequest(request.id),
      asks.words(reader, request.id),
      asks.contact(reader, request.id),
    ])
    const names = new Map(
      (await core.listPeople()).map((item) => [item.id, item.preferredName ?? item.name] as const),
    )
    const kept = contact ? null : await core.readField(viewer, person.id, 'personal_email', PURPOSE)
    return {
      asks: list.map((ask) => ({
        byName: names.get(ask.askedBy) ?? '',
        own: isOwn(ask),
        lastDay: ask.lastDay,
        reason: words.get(ask.id)?.reason ?? null,
        comment: words.get(ask.id)?.comment ?? null,
        askedAt: ask.askedAt,
        cancelledAt: ask.cancelledAt,
      })),
      contact: contact
        ? {
            email: contact.email,
            source: contact.confirmedBy === person.id ? 'person' : 'people_team',
            confirmedAt: contact.confirmedAt,
            confirmedByName: contact.confirmedBy ? (names.get(contact.confirmedBy) ?? null) : null,
          }
        : kept
          ? { email: kept, source: 'admission', confirmedAt: null, confirmedByName: null }
          : null,
    }
  }

  async confirmContact(viewer: Viewer, request: FlowRequest, person: Person, email: string): Promise<void> {
    if (request.closedAt) throw new FlowError('invalid_state', 'the request is closed')
    this.requirePersonalEmail(person, email)
    await this.deps.asks.confirmContact({
      requestId: request.id,
      personId: person.id,
      email,
      by: viewer.personId,
      at: this.now(),
    })
  }

  async cancelled(request: FlowRequest): Promise<void> {
    if (!request.personId || askedByLeaver(request)) return
    if (!(await this.openAsks(request)).some(isOwn)) return
    await this.tellPeople(request.personId, request.id, ({ name }) => [
      `*${name} também tinha pedido para sair*`,
      `O desligamento foi cancelado. Fale com ${name} antes de encerrar o assunto.`,
    ])
  }

  private requirePersonalEmail(person: Person, email: string): void {
    if (domainOf(email) === domainOf(person.workEmail)) throw new RegisterError('work_email')
  }

  private async ownFlow(personId: string): Promise<OwnFlow | null> {
    const open = (await this.deps.engine.ofPerson('offboarding', personId)).filter(
      (request) => request.closedAt === null,
    )
    for (const request of open) {
      const ask = (await this.deps.asks.ofRequest(request.id)).find(isOwn)
      if (askedByLeaver(request)) return { request, ask: ask ?? null }
      if (ask && ask.cancelledAt === null) return { request, ask }
    }
    return null
  }

  private async tellJoined(viewer: Viewer, personId: string, request: FlowRequest): Promise<void> {
    const asker = await this.deps.core.getPerson(viewer.personId)
    await this.tellPeople(personId, request.id, ({ name }) => [
      viewer.personId === personId
        ? `*${name} pediu para sair*`
        : `*${asker ? escapeText(nameOf(asker)) : 'Outra pessoa'} também pediu o desligamento de ${name}*`,
      `Já havia um pedido aberto para ${name}. Os dois estão na mesma página.`,
    ])
  }

  private async tellPeople(
    personId: string,
    requestId: string,
    linesFor: (about: { name: string }) => string[],
  ): Promise<void> {
    const { notify, peopleTeam, linkTo, core } = this.deps
    if (!notify || !peopleTeam) return
    try {
      const person = await core.getPerson(personId)
      if (!person) return
      const url = linkTo?.(requestId)
      const text = [
        ...linesFor({ name: escapeText(nameOf(person)) }),
        ...(url ? [`<${url}|Abrir o desligamento>`] : []),
      ].join('\n')
      const readers = (await peopleTeam()).filter((id) => id !== personId)
      await Promise.all(readers.map((id) => notify(id, text)))
    } catch (error) {
      console.error('exit register notice failed', error instanceof Error ? error.message : error)
    }
  }
}
