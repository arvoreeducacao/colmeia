import type { AccountCut, RevocationHold } from '../access/index.js'
import { localClock } from '../admission/time.js'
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
} from './model.js'

const FAST_ATTEMPTS = 12
const FAST_RETRY_MS = 5 * 60 * 1000
const SLOW_RETRY_MS = 60 * 60 * 1000
const TICK_MS = 20 * 1000

const CONVERSATION = 'prepare_conversation'
const unexpected: AccountCut = { outcome: 'failed', reason: 'Não deu para concluir agora.' }

export type CutoffAccess = {
  cutAccount(personId: string, systemId: string, closedBy: string): Promise<AccountCut>
  settleCut(personId: string, systemId: string, closedBy: string): Promise<void>
  holdRevocations(hold: RevocationHold): void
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
  exits?: { closeSlack(requestId: string): Promise<AccountCut | 'waiting'> }
}

type Found = { key: string; personId: string; output: ConversationOutput; cutoff: Cutoff }

const escapeText = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export function lineAfter(line: CutLine, cut: AccountCut, now: Date): CutLine {
  const attempts = line.attempts + 1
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

export function cutoffNotice(line: CutLine, name: string, timeZone: string, link: string | null): string {
  const person = escapeText(name)
  const reason = line.reason ? ` ${escapeText(line.reason)}` : ''
  const retry = line.nextAt
    ? ` A Colmeia tenta de novo às ${localClock(new Date(line.nextAt), timeZone)}.`
    : ''
  const email = line.system === 'google'
  const text =
    line.state === 'failed'
      ? `*${email ? `O e-mail de ${person} ainda está aberto` : `O Slack de ${person} ainda está aberto`}*\n${email ? 'A conversa de desligamento já aconteceu.' : 'A hora das despedidas já passou.'}${reason}${retry}`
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
      if (line?.state === 'pending' && Date.parse(line.at) > this.now().getTime()) return true
    }
    return false
  }

  private async work(requestId: string, force?: CutSystem): Promise<void> {
    const found = await this.find(requestId)
    if (!found) return
    for (const line of found.cutoff.lines) {
      const forced = line.system === force && (line.state === 'failed' || line.state === 'manual')
      if (!forced && !lineIsDue(line, this.now())) continue
      const cut = await this.cut(requestId, found, line.system).catch((error: unknown) => {
        console.error('offboarding cut-off refused', error instanceof Error ? error.message : error)
        return unexpected
      })
      if (cut === 'waiting') {
        if (line.state === 'failed')
          await this.change(requestId, found.key, line.system, (current) =>
            current.state === 'failed'
              ? { ...current, state: 'pending', nextAt: null, reason: null }
              : current,
          )
        continue
      }
      let news: CutLine | null = null
      await this.change(requestId, found.key, line.system, (current) => {
        if (current.state === 'done') return current
        const next = lineAfter(current, cut, this.now())
        if (next.state !== 'done' && next.state !== current.state) news = next
        return next
      })
      if (news) await this.tell(requestId, found.personId, news)
    }
  }

  private async cut(requestId: string, found: Found, system: CutSystem): Promise<AccountCut | 'waiting'> {
    const { access, exits } = this.deps
    if (system !== 'slack' || !exits)
      return access.cutAccount(found.personId, system, found.cutoff.confirmedBy)
    const cut = await exits.closeSlack(requestId)
    if (cut !== 'waiting' && (cut.outcome === 'removed' || cut.outcome === 'absent'))
      await access.settleCut(found.personId, system, found.cutoff.confirmedBy)
    return cut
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
      return {
        output: {
          ...parsed.data,
          cutoff: {
            ...cutoff,
            lines: cutoff.lines.map((line) => (line.system === system ? next(line) : line)),
          },
        },
      }
    })
  }

  private async tell(requestId: string, personId: string, line: CutLine): Promise<void> {
    const { core, notify, peopleTeam, linkTo, timeZone } = this.deps
    if (!notify || !peopleTeam) return
    const person = await core.getPerson(personId)
    const text = cutoffNotice(
      line,
      person?.preferredName ?? person?.name ?? 'quem está saindo',
      timeZone,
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
