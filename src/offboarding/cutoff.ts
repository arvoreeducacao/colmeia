import type { AccountCut, RevocationHold } from '../access/index.js'
import { localClock, localDate } from '../admission/time.js'
import type { CoreStore } from '../core/store.js'
import type { FlowEngine } from '../flows/engine.js'
import {
  type ConversationOutput,
  type CutLine,
  type Cutoff,
  type CutSystem,
  conversationOutputSchema,
  cutSystemSchema,
  lineIsDue,
  lineIsRefused,
  shortDate,
} from './model.js'

const FAST_ATTEMPTS = 12
const FAST_RETRY_MS = 5 * 60 * 1000
const SLOW_RETRY_MS = 60 * 60 * 1000
const TICK_MS = 20 * 1000
export const LATE_MS = 30 * 60 * 1000

const CONVERSATION = 'prepare_conversation'
const unexpected: AccountCut = { outcome: 'failed', reason: 'Não deu para concluir agora.' }

export type CutoffAccess = {
  cutAccount(personId: string, systemId: string, closedBy: string): Promise<AccountCut>
  settleCut(personId: string, systemId: string, closedBy: string): Promise<void>
  holdRevocations(hold: RevocationHold): void
}

export type WaitingCut = { outcome: 'waiting'; ask: { link: string | null } | null }
export type RefusedCut = { outcome: 'refused'; reason: string }

export type ExitCuts = {
  closeSlack(requestId: string): Promise<AccountCut | WaitingCut>
  suspendGoogle(
    requestId: string,
    suspend: () => Promise<AccountCut>,
    waited: boolean,
  ): Promise<AccountCut | WaitingCut | RefusedCut>
}

export type CutoffDeps = {
  engine: FlowEngine
  core: CoreStore
  access: CutoffAccess
  peopleTeam?: () => Promise<string[]>
  notify?: (personId: string, text: string) => Promise<unknown>
  linkTo?: (requestId: string) => string
  now?: () => Date
  timeZone: string
  exits?: ExitCuts
}

type Found = { key: string; personId: string; output: ConversationOutput; cutoff: Cutoff }

const escapeText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function lineAfter(line: CutLine, cut: AccountCut | RefusedCut, now: Date): CutLine {
  const attempts = line.attempts + 1
  if (cut.outcome === 'refused')
    return {
      ...line,
      state: 'failed',
      attempts,
      nextAt: null,
      reason: cut.reason,
      wait: { toldAt: null, lateAt: null },
    }
  if (cut.outcome === 'by_hand')
    return { ...line, state: 'manual', attempts, nextAt: null, reason: cut.reason }
  if (cut.outcome === 'failed') {
    const wait = attempts < FAST_ATTEMPTS ? FAST_RETRY_MS : SLOW_RETRY_MS
    return {
      ...line,
      state: 'failed',
      attempts,
      nextAt: new Date(now.getTime() + wait).toISOString(),
      reason: cut.reason,
    }
  }
  return { ...line, state: 'done', attempts, nextAt: null, reason: null, doneAt: now.toISOString() }
}

export function lineWaiting(
  line: CutLine,
  asked: boolean,
  now: Date,
): { line: CutLine; news: 'waiting' | 'late' | null } {
  const at = now.toISOString()
  const wait = line.wait ?? { toldAt: null, lateAt: null }
  const waiting: CutLine = { ...line, state: 'pending', nextAt: null, reason: null, wait }
  if (asked && !wait.toldAt) return { line: { ...waiting, wait: { ...wait, toldAt: at } }, news: 'waiting' }
  if (asked && wait.toldAt && !wait.lateAt && now.getTime() - Date.parse(wait.toldAt) >= LATE_MS)
    return { line: { ...waiting, wait: { ...wait, lateAt: at } }, news: 'late' }
  return { line: line.wait && line.state === 'pending' ? line : waiting, news: null }
}

export function waitingNotice(input: {
  line: CutLine
  name: string
  late: boolean
  now: Date
  timeZone: string
  confirmLink: string | null
  link: string | null
}): string {
  const { line, late, now, timeZone, confirmLink, link } = input
  const person = escapeText(input.name)
  const at = new Date(line.at)
  const day = localDate(at, timeZone)
  const when = `${localClock(at, timeZone)}${day === localDate(now, timeZone) ? '' : ` de ${shortDate(day)}`}`
  const text = late
    ? `*A suspensão do e-mail de ${person} está atrasada*\nEra para acontecer às ${when} e ainda espera a confirmação de alguém do time de Gente. O e-mail segue aberto até lá.`
    : `*A suspensão do e-mail de ${person} espera uma confirmação*\nEra para acontecer às ${when}. Assim que alguém do time de Gente confirmar a saída, a Colmeia suspende o e-mail sozinha.`
  if (confirmLink) return `${text}\n<${confirmLink}|Abrir a página para confirmar>`
  return link ? `${text} Para confirmar, abra o desligamento.\n<${link}|Abrir o desligamento>` : text
}

export function cutoffNotice(line: CutLine, name: string, timeZone: string, link: string | null): string {
  const person = escapeText(name)
  const reason = line.reason ? ` ${escapeText(line.reason)}` : ''
  const retry = line.nextAt
    ? ` A Colmeia tenta de novo às ${localClock(new Date(line.nextAt), timeZone)}.`
    : ''
  const email = line.system === 'google'
  const refused = lineIsRefused(line)
    ? ' Peça o ok de novo no desligamento, ou suspenda a conta no Google e marque na Colmeia.'
    : ''
  const text =
    line.state === 'failed'
      ? `*${email ? `O e-mail de ${person} ainda está aberto` : `O Slack de ${person} ainda está aberto`}*\n${email ? 'A conversa de desligamento já aconteceu.' : 'A hora das despedidas já passou.'}${reason}${refused}${retry}`
      : `*${email ? `Suspenda o e-mail de ${person} no Google` : `Encerre o Slack de ${person}`}*\n${email ? 'A conversa de desligamento já aconteceu.' : 'A hora das despedidas já passou.'}${reason} Depois, marque na Colmeia.`
  return link ? `${text}\n<${link}|Abrir o desligamento>` : text
}

export class CutoffRunner {
  private readonly queue = new Map<string, Promise<void>>()
  private timer: NodeJS.Timeout | null = null
  private ticking = false

  constructor(private readonly deps: CutoffDeps) {
    deps.access.holdRevocations((personId, systemId) => this.isHeld(personId, systemId))
  }

  start(intervalMs = TICK_MS): void {
    if (this.timer) return
    this.timer = setInterval(() => void this.tick(), intervalMs)
    this.timer.unref()
    void this.tick()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private now(): Date {
    return (this.deps.now ?? (() => new Date()))()
  }

  async tick(): Promise<void> {
    if (this.ticking) return
    this.ticking = true
    try {
      for (const request of await this.deps.engine.openRequests('offboarding')) {
        if (request.status === 'running') await this.run(request.id)
      }
    } catch (error) {
      console.error('offboarding cut-off tick failed', error instanceof Error ? error.message : error)
    } finally {
      this.ticking = false
    }
  }

  run(requestId: string, force?: CutSystem): Promise<void> {
    const previous = this.queue.get(requestId) ?? Promise.resolve()
    const next = previous.then(() =>
      this.work(requestId, force).catch((error: unknown) => {
        console.error(
          `offboarding cut-off for ${requestId} failed`,
          error instanceof Error ? error.message : error,
        )
      }),
    )
    this.queue.set(requestId, next)
    void next.then(() => {
      if (this.queue.get(requestId) === next) this.queue.delete(requestId)
    })
    return next
  }

  async markDone(requestId: string, system: CutSystem, doneBy: string): Promise<boolean> {
    const found = await this.find(requestId)
    if (!found) return false
    let marked = false
    await this.change(requestId, found.key, system, (line) => {
      if (line.state !== 'failed' && line.state !== 'manual') return line
      marked = true
      return {
        ...line,
        state: 'done',
        nextAt: null,
        reason: null,
        doneAt: this.now().toISOString(),
        doneBy,
      }
    })
    if (marked) await this.deps.access.settleCut(found.personId, system, doneBy)
    return marked
  }

  async find(requestId: string): Promise<Found | undefined> {
    const { engine } = this.deps
    const request = await engine.requestOf(requestId)
    if (request?.kind !== 'offboarding' || request.status !== 'running' || !request.personId) return undefined
    const key = (await engine.stepsOf(requestId)).find((step) => step.definition.action === CONVERSATION)?.key
    if (!key) return undefined
    let found: Found | undefined
    const personId = request.personId
    await engine.patchStep(requestId, key, (step) => {
      const parsed = conversationOutputSchema.safeParse(step.output)
      if (step.status === 'done' && parsed.success && parsed.data.cutoff)
        found = { key, personId, output: parsed.data, cutoff: parsed.data.cutoff }
      return undefined
    })
    return found
  }

  private async isHeld(personId: string, systemId: string): Promise<boolean> {
    const system = cutSystemSchema.safeParse(systemId)
    if (!system.success) return false
    const { engine } = this.deps
    for (const request of await engine.ofPerson('offboarding', personId)) {
      if (request.status !== 'running') continue
      const step = (await engine.stepsOf(request.id)).find((item) => item.definition.action === CONVERSATION)
      const line = conversationOutputSchema
        .safeParse(step?.output)
        .data?.cutoff?.lines.find((item) => item.system === system.data)
      if (line?.state === 'pending' && (line.wait || Date.parse(line.at) > this.now().getTime())) return true
    }
    return false
  }

  private async work(requestId: string, force?: CutSystem): Promise<void> {
    const found = await this.find(requestId)
    if (!found) return
    for (const line of found.cutoff.lines) {
      const forced = line.system === force && (line.state === 'failed' || line.state === 'manual')
      if (!forced && !lineIsDue(line, this.now())) continue
      const cut = await this.cut(requestId, found, line).catch((error: unknown) => {
        console.error('offboarding cut-off refused', error instanceof Error ? error.message : error)
        return unexpected
      })
      if (cut.outcome === 'waiting') {
        await this.keepWaiting(requestId, found, line.system, cut)
        continue
      }
      if (cut.outcome === 'refused' && lineIsRefused(line)) continue
      let news: CutLine | null = null
      await this.change(requestId, found.key, line.system, (current) => {
        if (current.state === 'done') return current
        const next = lineAfter(current, cut, this.now())
        const refusedNow = cut.outcome === 'refused' && !lineIsRefused(current)
        if (next.state !== 'done' && (next.state !== current.state || refusedNow)) news = next
        return next
      })
      const told = news as CutLine | null
      if (told)
        await this.tell(requestId, found.personId, (name, link) =>
          cutoffNotice(told, name, this.deps.timeZone, link),
        )
    }
  }

  private async cut(
    requestId: string,
    found: Found,
    { system, wait }: CutLine,
  ): Promise<AccountCut | WaitingCut | RefusedCut> {
    const { access, exits } = this.deps
    const { confirmedBy } = found.cutoff
    const byAccess = () => access.cutAccount(found.personId, system, confirmedBy)
    if (!exits) return byAccess()
    if (system === 'google') return exits.suspendGoogle(requestId, byAccess, wait !== null)
    const cut = await exits.closeSlack(requestId)
    if (cut.outcome === 'removed' || cut.outcome === 'absent')
      await access.settleCut(found.personId, system, confirmedBy)
    return cut
  }

  private async keepWaiting(
    requestId: string,
    found: Found,
    system: CutSystem,
    { ask }: WaitingCut,
  ): Promise<void> {
    let news: { line: CutLine; late: boolean } | null = null
    await this.change(requestId, found.key, system, (current) => {
      if (current.state !== 'pending' && current.state !== 'failed') return current
      if (system === 'slack')
        return current.state === 'failed'
          ? { ...current, state: 'pending', nextAt: null, reason: null }
          : current
      const next = lineWaiting(current, ask !== null, this.now())
      if (next.news) news = { line: next.line, late: next.news === 'late' }
      return next.line
    })
    const told = news as { line: CutLine; late: boolean } | null
    if (!told) return
    await this.tell(requestId, found.personId, (name, link) =>
      waitingNotice({
        ...told,
        name,
        now: this.now(),
        timeZone: this.deps.timeZone,
        confirmLink: ask?.link ?? null,
        link,
      }),
    )
  }

  private async change(
    requestId: string,
    key: string,
    system: CutSystem,
    next: (line: CutLine) => CutLine,
  ): Promise<void> {
    await this.deps.engine.patchStep(requestId, key, (step) => {
      const parsed = conversationOutputSchema.safeParse(step.output)
      if (!parsed.success || !parsed.data.cutoff) return undefined
      const { cutoff } = parsed.data
      const lines = cutoff.lines.map((line) => (line.system === system ? next(line) : line))
      if (lines.every((line, index) => line === cutoff.lines[index])) return undefined
      return { output: { ...parsed.data, cutoff: { ...cutoff, lines } } }
    })
  }

  private async tell(
    requestId: string,
    personId: string,
    textFor: (name: string, link: string | null) => string,
  ): Promise<void> {
    const { core, notify, peopleTeam, linkTo } = this.deps
    if (!notify || !peopleTeam) return
    const person = await core.getPerson(personId)
    const text = textFor(
      person?.preferredName ?? person?.name ?? 'quem está saindo',
      linkTo?.(requestId) ?? null,
    )
    for (const id of await peopleTeam()) {
      if (id === personId) continue
      await notify(id, text).catch((error: unknown) => {
        console.error('offboarding cut-off notice failed', error instanceof Error ? error.message : error)
      })
    }
  }
}
