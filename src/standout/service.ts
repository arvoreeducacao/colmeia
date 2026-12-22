import { createHash } from 'node:crypto'
import type { AgentActionLog } from '../agents/actions.js'
import { type ModelGateway, ModelGatewayError } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import type { Reader } from '../security/audit.js'
import type { FieldVault, SealedRef } from '../security/vault.js'
import { answerInputSchema, type EvidenceItem, type StandoutAnswer, type StandoutContent } from './model.js'
import { AGENT, hasEnoughRecords, readStandout, recordOf } from './reader.js'
import { settingsInputSchema } from './settings.js'
import type { StandoutStore } from './store.js'

export type StandoutSource = {
  stampOf(person: Person): Promise<string[]>
  itemsOf(reader: Reader, person: Person, from: string, to: string): Promise<EvidenceItem[]>
}

export type StandoutDeps = {
  store: StandoutStore
  core: Pick<CoreStore, 'getPerson' | 'listPeople' | 'listPositions' | 'listTeams' | 'listEvents'>
  vault: FieldVault
  gateway: ModelGateway
  actions: AgentActionLog
  sources: readonly StandoutSource[]
  daysWithoutConversation?: (person: Person) => Promise<number | null>
  now?: () => Date
}

export class StandoutError extends Error {
  constructor(readonly code: 'not_found' | 'forbidden') {
    super(code)
    this.name = 'StandoutError'
  }
}

const DAY = 86_400_000
const REREAD_DAYS = 30
const WINDOW_DAYS = 365
const BATCH = 20
const RETRY_MS = DAY
const PURPOSE = 'standout_signal'
const readStatuses = new Set<Person['status']>(['active', 'on_leave'])

const hashOf = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

const signalRef = (personId: string): SealedRef => ({
  subject: { kind: 'person', id: personId },
  field: 'standout_signal',
  tier: 'development',
})

const isPeopleTeam = (viewer: Viewer) => viewer.roles.includes('people_team')

export type StandoutView = {
  enabled: boolean
  tooFewRecords: boolean
  signal:
    | (StandoutContent & {
        readAt: string
        unnoticed: {
          samePositionSince: string | null
          leaderSince: string | null
          daysWithoutConversation: number | null
        }
      })
    | null
  answer: { value: StandoutAnswer; by: string | null; at: string | null } | null
}

export class StandoutService {
  private readonly now: () => Date
  private readonly failed = new Map<string, number>()
  private ticker: NodeJS.Timeout | null = null
  private running: Promise<number> | null = null

  constructor(private readonly deps: StandoutDeps) {
    this.now = deps.now ?? (() => new Date())
  }

  private requirePeopleTeam(viewer: Viewer): void {
    if (!isPeopleTeam(viewer)) throw new StandoutError('forbidden')
  }

  private async requirePerson(viewer: Viewer, personId: string): Promise<Person> {
    const person = await this.deps.core.getPerson(personId)
    if (!person) throw new StandoutError('not_found')
    if (!isPeopleTeam(viewer) || viewer.personId === personId) {
      await this.deps.vault.denied({ personId: viewer.personId, purpose: PURPOSE }, signalRef(personId))
      throw new StandoutError('forbidden')
    }
    return person
  }

  private async nameOf(personId: string | null): Promise<string | null> {
    const person = personId ? await this.deps.core.getPerson(personId) : undefined
    return person ? (person.preferredName ?? person.name) : null
  }

  async settings(viewer: Viewer) {
    this.requirePeopleTeam(viewer)
    const { enabled, criteria, minimum, changedBy, changedAt } = await this.deps.store.settings()
    return { enabled, criteria, minimum, changedBy: await this.nameOf(changedBy), changedAt }
  }

  async saveSettings(viewer: Viewer, raw: unknown) {
    this.requirePeopleTeam(viewer)
    await this.deps.store.saveSettings(settingsInputSchema.parse(raw), viewer.personId)
    return this.settings(viewer)
  }

  async view(viewer: Viewer, personId: string): Promise<StandoutView> {
    const person = await this.requirePerson(viewer, personId)
    const { enabled } = await this.deps.store.settings()
    const reading = enabled ? await this.deps.store.reading(personId) : undefined
    const none = { enabled, tooFewRecords: false, signal: null, answer: null }
    if (!reading || !readStatuses.has(person.status)) return none
    if (!reading.standing) return { ...none, tooFewRecords: !reading.enoughRecords }
    const content = await this.deps.vault.readOne(
      { personId: viewer.personId, purpose: PURPOSE },
      { ...signalRef(personId), sealed: reading.content },
    )
    if (!content) return none
    return {
      enabled,
      tooFewRecords: false,
      signal: {
        ...(JSON.parse(content) as StandoutContent),
        readAt: reading.readAt,
        unnoticed: await this.unnoticed(viewer, person),
      },
      answer: reading.answer
        ? { value: reading.answer, by: await this.nameOf(reading.answeredBy), at: reading.answeredAt }
        : null,
    }
  }

  private async unnoticed(viewer: Viewer, person: Person) {
    const [events, days] = await Promise.all([
      this.deps.core.listEvents(viewer, person.id),
      this.deps.daysWithoutConversation?.(person).catch(() => null) ?? null,
    ])
    const last = (type: 'position_changed' | 'leader_changed') =>
      events.find((event) => event.type === type)?.occurredAt ?? null
    return {
      samePositionSince: last('position_changed'),
      leaderSince: last('leader_changed'),
      daysWithoutConversation: days,
    }
  }

  async answer(viewer: Viewer, personId: string, raw: unknown): Promise<StandoutView> {
    await this.requirePerson(viewer, personId)
    const { answer } = answerInputSchema.parse(raw)
    if (!(await this.deps.store.answer(personId, answer, viewer.personId)))
      throw new StandoutError('not_found')
    return this.view(viewer, personId)
  }

  async waiting(viewer: Viewer) {
    this.requirePeopleTeam(viewer)
    const { enabled } = await this.deps.store.settings()
    if (!enabled) return []
    const [rows, people, teams, positions] = await Promise.all([
      this.deps.store.waiting(),
      this.deps.core.listPeople(),
      this.deps.core.listTeams(),
      this.deps.core.listPositions(),
    ])
    return rows.flatMap(({ personId, readAt }) => {
      const person = people.find((item) => item.id === personId)
      if (!person || personId === viewer.personId || !readStatuses.has(person.status)) return []
      return [
        {
          personId,
          name: person.preferredName ?? person.name,
          positionTitle: positions.find((item) => item.id === person.positionId)?.title ?? null,
          teamName: teams.find((item) => item.id === person.teamId)?.name ?? null,
          readAt,
        },
      ]
    })
  }

  sweep(): Promise<number> {
    this.running ??= this.runSweep().finally(() => {
      this.running = null
    })
    return this.running
  }

  private async runSweep(): Promise<number> {
    const settings = await this.deps.store.settings()
    if (!settings.enabled) return 0
    const [everyone, positions, stamps] = await Promise.all([
      this.deps.core.listPeople(),
      this.deps.core.listPositions(),
      this.deps.store.stamps(),
    ])
    const people = everyone.filter((person) => readStatuses.has(person.status))
    const current = new Set(people.map((person) => person.id))
    await this.deps.store.forget([...stamps.keys()].filter((id) => !current.has(id)))
    const now = this.now().getTime()
    const oldestFirst = people
      .filter((person) => now - (this.failed.get(person.id) ?? Number.NEGATIVE_INFINITY) >= RETRY_MS)
      .sort((a, b) => (stamps.get(a.id)?.readAt ?? '').localeCompare(stamps.get(b.id)?.readAt ?? ''))
    let read = 0
    for (const person of oldestFirst) {
      if (read >= BATCH) break
      const before = stamps.get(person.id)
      try {
        const parts = await Promise.all(this.deps.sources.map((source) => source.stampOf(person)))
        const stamp = hashOf([settings.version, ...parts])
        const stale = !before || now - Date.parse(before.readAt) >= REREAD_DAYS * DAY
        if (before?.stamp === stamp && !stale) continue
        const role = positions.find((item) => item.id === person.positionId)?.title ?? null
        if (await this.read(person, role, settings, stamp, before?.evidenceHash)) read += 1
        this.failed.delete(person.id)
      } catch (error) {
        if (error instanceof ModelGatewayError && error.code === 'not_configured') return read
        this.failed.set(person.id, now)
        console.error('standout reading failed', error instanceof Error ? error.message : error)
      }
    }
    return read
  }

  private async read(
    person: Person,
    role: string | null,
    settings: Awaited<ReturnType<StandoutStore['settings']>>,
    stamp: string,
    previousHash: string | undefined,
  ): Promise<boolean> {
    const now = this.now()
    const to = now.toISOString().slice(0, 10)
    const from = new Date(now.getTime() - WINDOW_DAYS * DAY).toISOString().slice(0, 10)
    const reader: Reader = { agent: AGENT, purpose: PURPOSE }
    const items = (
      await Promise.all(this.deps.sources.map((source) => source.itemsOf(reader, person, from, to)))
    ).flat()
    const record = recordOf(items, [person.name, person.preferredName])
    const evidenceHash = hashOf([settings.version, role, record.map(({ item }) => item)])
    if (previousHash === evidenceHash) {
      await this.deps.store.touch(person.id, stamp, now.toISOString())
      return false
    }
    const enoughRecords = hasEnoughRecords(record)
    const content = enoughRecords
      ? await readStandout(this.deps.gateway, this.deps.actions, {
          personId: person.id,
          role,
          record,
          settings,
        })
      : null
    await this.deps.store.save({
      personId: person.id,
      stamp,
      evidenceHash,
      enoughRecords,
      content: await this.deps.vault.sealNullable(
        signalRef(person.id),
        content ? JSON.stringify(content) : null,
      ),
      readAt: now.toISOString(),
    })
    return enoughRecords
  }

  start(intervalMs = 60 * 60 * 1000): void {
    if (this.ticker) return
    const run = () =>
      this.sweep().catch((error: unknown) =>
        console.error('standout sweep failed', error instanceof Error ? error.message : error),
      )
    void run()
    this.ticker = setInterval(run, intervalMs)
    this.ticker.unref()
  }

  stop(): void {
    if (this.ticker) clearInterval(this.ticker)
    this.ticker = null
  }
}
