import type { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import {
  type ActionContext,
  type ActionResult,
  type FlowAction,
  type FlowEngine,
  FlowError,
  localDate,
} from '../flows/engine.js'
import { type FlowRequest, type FlowStep, finishedStep } from '../flows/model.js'
import type { Reader } from '../security/audit.js'
import type { FieldVault, SealedRef } from '../security/vault.js'
import { type ExitAsks, isOwn } from './asks.js'
import { bookedMeetings, exitOutputSchema, leaverDecided, shortDate } from './model.js'
import type { ExitReasons } from './reasons.js'
import {
  RECORD_TALK,
  readsTalks,
  type TalkErrorCode,
  type TalkField,
  type TalkInput,
  type TalkPage,
  talkFieldSchema,
} from './talk-model.js'

const PURPOSE = 'offboarding'

export class TalkError extends Error {
  constructor(readonly code: TalkErrorCode) {
    super(`exit talk: ${code}`)
    this.name = 'TalkError'
  }
}

export type ExitTalk = {
  requestId: string
  personId: string
  happenedOn: string
  heldBy: string | null
  recordedBy: string | null
  recordedAt: string
  leadersReadReason: boolean
}

type TalkRow = {
  request_id: string
  person_id: string
  happened_on: string
  held_by: string | null
  reason: string | null
  notes: string
  recorded_by: string | null
  recorded_at: Date
  leaders_read_reason: boolean
}

const fieldNames = { reason: 'exit_reason', notes: 'exit_talk' } as const satisfies Record<TalkField, string>

const talkRef = (field: TalkField, personId: string, requestId: string): SealedRef => ({
  subject: { kind: 'person', id: personId },
  field: fieldNames[field],
  tier: 'personal',
  scope: `talk:${requestId}`,
})

const talkFromRow = (row: TalkRow): ExitTalk => ({
  requestId: row.request_id,
  personId: row.person_id,
  happenedOn: row.happened_on,
  heldBy: row.held_by,
  recordedBy: row.recorded_by,
  recordedAt: row.recorded_at.toISOString(),
  leadersReadReason: row.leaders_read_reason,
})

export class ExitTalks {
  constructor(
    private readonly pool: Pool,
    private readonly vault: FieldVault,
  ) {}

  private async row(requestId: string): Promise<TalkRow | undefined> {
    const { rows } = await this.pool.query<TalkRow>('SELECT * FROM exit_talks WHERE request_id = $1', [
      requestId,
    ])
    return rows[0]
  }

  async of(requestId: string): Promise<ExitTalk | null> {
    const row = await this.row(requestId)
    return row ? talkFromRow(row) : null
  }

  async words(
    reader: Reader,
    requestId: string,
    fields: readonly TalkField[],
  ): Promise<Record<TalkField, string | null>> {
    const words: Record<TalkField, string | null> = { reason: null, notes: null }
    const row = await this.row(requestId)
    if (!row || fields.length === 0) return words
    const opened = await this.vault.read(
      reader,
      fields.map((field) => ({ ...talkRef(field, row.person_id, requestId), sealed: row[field] })),
    )
    fields.forEach((field, index) => {
      words[field] = opened[index] ?? null
    })
    return words
  }

  async reasonsOf(reader: Reader, requestIds: readonly string[]): Promise<Map<string, string | null>> {
    if (requestIds.length === 0) return new Map()
    const { rows } = await this.pool.query<Pick<TalkRow, 'request_id' | 'person_id' | 'reason'>>(
      'SELECT request_id, person_id, reason FROM exit_talks WHERE request_id = ANY($1::uuid[])',
      [requestIds],
    )
    const opened = await this.vault.read(
      reader,
      rows.map((row) => ({ ...talkRef('reason', row.person_id, row.request_id), sealed: row.reason })),
    )
    return new Map(rows.map((row, index) => [row.request_id, opened[index] ?? null]))
  }

  async save(
    input: TalkInput & { requestId: string; personId: string; by: string; at: Date },
  ): Promise<void> {
    const { requestId, personId } = input
    await this.pool.query(
      `INSERT INTO exit_talks (request_id, person_id, happened_on, held_by, reason, notes, recorded_by, recorded_at, leaders_read_reason)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, coalesce((SELECT leaders_read_reason FROM exit_settings), false))
       ON CONFLICT (request_id) DO UPDATE
       SET happened_on = EXCLUDED.happened_on, held_by = EXCLUDED.held_by, reason = EXCLUDED.reason,
           notes = EXCLUDED.notes, recorded_by = EXCLUDED.recorded_by, recorded_at = EXCLUDED.recorded_at`,
      [
        requestId,
        personId,
        input.happenedOn,
        input.heldBy,
        await this.vault.sealNullable(talkRef('reason', personId, requestId), input.reason),
        await this.vault.seal(talkRef('notes', personId, requestId), input.notes),
        input.by,
        input.at,
      ],
    )
  }
}

export type TalkDeskDeps = {
  engine: Pick<FlowEngine, 'view' | 'requestOf' | 'stepsOf' | 'patchStep' | 'completeStep'>
  core: Pick<CoreStore, 'getPerson' | 'isLeaderOf'>
  talks: ExitTalks
  asks: Pick<ExitAsks, 'ofRequest' | 'words' | 'leadersReadReason'>
  reasons: Pick<ExitReasons, 'open'>
  peopleTeam?: () => Promise<string[]>
  timeZone: string
  now?: () => Date
}

type Exit = { request: FlowRequest; person: Person; steps: FlowStep[]; voluntary: boolean }

const records = (viewer: Viewer) => viewer.roles.includes('people_team')
const nameOf = (person: Pick<Person, 'name' | 'preferredName'>) => person.preferredName ?? person.name

export class TalkDesk {
  constructor(private readonly deps: TalkDeskDeps) {}

  action(): FlowAction {
    return {
      key: RECORD_TALK,
      name: 'Pedir o registro da conversa de saída',
      run: (ctx) => this.run(ctx),
      completed: (ctx) => this.completed(ctx.request.id),
    }
  }

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  private async run(ctx: ActionContext): Promise<ActionResult> {
    const steps = await this.deps.engine.stepsOf(ctx.request.id)
    return this.isVoluntary(ctx.request, steps)
      ? { status: 'done', note: 'Com Gente' }
      : { status: 'skipped', note: 'Só para quem pediu para sair.' }
  }

  private async completed(requestId: string): Promise<{ note: string }> {
    const talk = await this.deps.talks.of(requestId)
    if (!talk) throw new FlowError('invalid_state', 'the talk is recorded on its own page')
    return { note: await this.noteOf(talk) }
  }

  private async noteOf(talk: Pick<ExitTalk, 'happenedOn' | 'heldBy'>): Promise<string> {
    const host = await this.nameById(talk.heldBy)
    return `A conversa aconteceu em ${shortDate(talk.happenedOn)}${host ? `, com ${host}` : ''}.`
  }

  private async nameById(id: string | null): Promise<string | null> {
    const person = id ? await this.deps.core.getPerson(id) : undefined
    return person ? nameOf(person) : null
  }

  private isVoluntary(request: FlowRequest, steps: readonly FlowStep[]): boolean {
    const exit = steps.find((step) => step.definition.action === 'draft_exit')
    return leaverDecided(request, exitOutputSchema.safeParse(exit?.output).data)
  }

  private async exitOf(viewer: Viewer, requestId: string): Promise<Exit> {
    const { request } = await this.deps.engine.view(viewer, requestId)
    if (request.kind !== 'offboarding' || !request.personId)
      throw new FlowError('not_found', 'offboarding not found')
    if (request.personId === viewer.personId)
      throw new FlowError('forbidden', 'who leaves does not read the record')
    const [person, steps] = await Promise.all([
      this.deps.core.getPerson(request.personId),
      this.deps.engine.stepsOf(requestId),
    ])
    if (!person) throw new FlowError('not_found', 'offboarding not found')
    return { request, person, steps, voluntary: this.isVoluntary(request, steps) }
  }

  async page(viewer: Viewer, requestId: string): Promise<TalkPage> {
    const exit = await this.exitOf(viewer, requestId)
    const { request, person, steps, voluntary } = exit
    const reads = readsTalks(viewer.roles)
    const reader = { personId: viewer.personId, purpose: PURPOSE }
    const talk = await this.deps.talks.of(requestId)
    const leadersReadReason = talk ? talk.leadersReadReason : await this.deps.asks.leadersReadReason()
    const fields = reads ? talkFieldSchema.options : await this.leaderFields(viewer, person.id, talk)
    const canRecord = this.canRecord(viewer, exit)
    const [words, hosts, open, asked, heldBy, recordedByName] = await Promise.all([
      this.deps.talks.words(reader, requestId, fields),
      canRecord ? this.hosts(viewer, person.id, talk?.heldBy ?? null) : [],
      canRecord ? this.deps.reasons.open('person') : [],
      reads ? this.askedBy(reader, requestId) : null,
      this.nameById(talk?.heldBy ?? null),
      this.nameById(talk?.recordedBy ?? null),
    ])
    const names = open.map((reason) => reason.name)
    const kept = [words.reason, asked?.reason ?? null].filter(
      (name): name is string => name !== null && !names.includes(name),
    )
    const step = steps.find((item) => item.definition.action === RECORD_TALK)
    return {
      person: { id: person.id, name: person.name },
      today: localDate(this.now(), this.deps.timeZone),
      voluntary,
      canRecord,
      canLeaveOut:
        canRecord && request.closedAt === null && !talk && step !== undefined && !finishedStep(step.status),
      leadersReadReason,
      planned: this.plannedIn(steps),
      hosts,
      reasons: canRecord ? [...names, ...new Set(kept)] : [],
      asked,
      talk: talk && {
        happenedOn: talk.happenedOn,
        heldBy: talk.heldBy && heldBy ? { id: talk.heldBy, name: heldBy } : null,
        recordedAt: talk.recordedAt,
        recordedByName,
        ...words,
      },
    }
  }

  private async leaderFields(
    viewer: Viewer,
    personId: string,
    talk: ExitTalk | null,
  ): Promise<readonly TalkField[]> {
    if (!talk?.leadersReadReason) return []
    return (await this.deps.core.isLeaderOf(viewer.personId, personId)) ? ['reason'] : []
  }

  async record(viewer: Viewer, requestId: string, input: TalkInput): Promise<TalkPage> {
    if (!records(viewer)) throw new FlowError('forbidden', 'only the people team records the talk')
    const exit = await this.exitOf(viewer, requestId)
    if (!exit.voluntary) throw new TalkError('not_voluntary')
    if (!this.canRecord(viewer, exit)) throw new FlowError('invalid_state', 'the exit is not approved yet')
    const now = this.now()
    if (input.happenedOn > localDate(now, this.deps.timeZone)) throw new TalkError('future_day')
    const before = await this.page(viewer, requestId)
    if (input.reason !== null && !before.reasons.includes(input.reason)) throw new TalkError('unknown_reason')
    if (!before.hosts.some((host) => host.id === input.heldBy)) throw new TalkError('unknown_host')
    await this.deps.talks.save({
      ...input,
      requestId,
      personId: exit.person.id,
      by: viewer.personId,
      at: now,
    })
    await this.settle(viewer, exit, input)
    return this.page(viewer, requestId)
  }

  private async settle(viewer: Viewer, { request, steps }: Exit, input: TalkInput): Promise<void> {
    const step = steps.find((item) => item.definition.action === RECORD_TALK)
    if (!step || request.closedAt) return
    if (step.status === 'waiting') {
      await this.deps.engine.completeStep(viewer, request.id, step.key, null)
      return
    }
    if (step.status !== 'done') return
    const note = await this.noteOf(input)
    await this.deps.engine.patchStep(request.id, step.key, () => ({ note }))
  }

  private canRecord(viewer: Viewer, { request, steps, voluntary }: Exit): boolean {
    const exit = steps.find((step) => step.definition.action === 'draft_exit')
    return records(viewer) && voluntary && exit?.status === 'done' && request.status !== 'cancelled'
  }

  private plannedIn(steps: readonly FlowStep[]): TalkPage['planned'] {
    const meeting = steps.flatMap(bookedMeetings).find((item) => item.with === 'people_team')
    if (!meeting) return null
    return { date: localDate(new Date(meeting.startsAt), this.deps.timeZone), heldBy: meeting.hostId }
  }

  private async hosts(viewer: Viewer, leaverId: string, kept: string | null) {
    const ids = new Set([
      ...((await this.deps.peopleTeam?.()) ?? []),
      viewer.personId,
      ...(kept ? [kept] : []),
    ])
    ids.delete(leaverId)
    const people = await Promise.all([...ids].map((id) => this.deps.core.getPerson(id)))
    return people
      .filter((person): person is Person => person !== undefined)
      .map((person) => ({ id: person.id, name: nameOf(person) }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  }

  private async askedBy(reader: Reader, requestId: string): Promise<TalkPage['asked']> {
    const own = (await this.deps.asks.ofRequest(requestId)).find(isOwn)
    if (!own) return null
    return (await this.deps.asks.words(reader, requestId)).get(own.id) ?? null
  }
}
