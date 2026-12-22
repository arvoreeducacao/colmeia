import { randomUUID } from 'node:crypto'
import type { Pool } from '../db/pool.js'
import { envelopeKeyId, type FieldVault, type SealedRef } from '../security/vault.js'
import { CoreEventBus } from './events.js'
import { FieldReadDenied, personFieldTier, UnknownField } from './fields.js'
import { chainAbove, directReports, isLeaderOf, type ReportingLines } from './org.js'
import { canAgentRead, canRead } from './policy.js'
import { showMerges } from './positions.js'
import { visibleEvents } from './timeline.js'
import {
  type Person,
  type PersonStatus,
  type Position,
  personSchema,
  positionSchema,
  type Seniority,
  type Team,
  type TimelineEvent,
  teamSchema,
  timelineEventSchema,
  type Viewer,
} from './types.js'

type PersonRow = {
  id: string
  name: string
  preferred_name: string | null
  work_email: string
  position_id: string | null
  team_id: string | null
  leader_id: string | null
  status: PersonStatus
  start_date: string | null
  end_date: string | null
  seniority_id: string | null
  seniority_name: string | null
}

type EventRow = {
  id: string
  person_id: string
  type: TimelineEvent['type']
  occurred_at: Date
  source: string
  tier: TimelineEvent['tier']
  summary: string
  ref: string | null
}

const personFromRow = (row: PersonRow): Person => ({
  id: row.id,
  name: row.name,
  preferredName: row.preferred_name,
  workEmail: row.work_email,
  positionId: row.position_id,
  teamId: row.team_id,
  leaderId: row.leader_id,
  status: row.status,
  startDate: row.start_date,
  endDate: row.end_date,
  seniorityId: row.seniority_id,
  seniorityName: row.seniority_name,
})

const personSelect =
  'SELECT p.*, s.name AS seniority_name FROM people p LEFT JOIN seniorities s ON s.id = p.seniority_id'

const eventFromRow = (row: EventRow): TimelineEvent => ({
  id: row.id,
  personId: row.person_id,
  type: row.type,
  occurredAt: row.occurred_at.toISOString(),
  source: row.source,
  tier: row.tier,
  summary: row.summary,
  ref: row.ref,
})

export type PeopleFilter = { teamId?: string; status?: PersonStatus }

export class CoreStore {
  readonly events = new CoreEventBus()

  constructor(
    private readonly pool: Pool,
    private readonly vault?: FieldVault,
  ) {}

  async upsertPosition(input: Position): Promise<Position> {
    const position = positionSchema.parse(input)
    await this.pool.query(
      `INSERT INTO positions (id, title, level, track) VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET title = $2, level = $3, track = $4`,
      [position.id, position.title, position.level, position.track],
    )
    return position
  }

  async upsertTeam(input: Team): Promise<Team> {
    const team = teamSchema.parse(input)
    await this.pool.query(
      `INSERT INTO teams (id, name, parent_id, lead_id) VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET name = $2, parent_id = $3, lead_id = $4`,
      [team.id, team.name, team.parentId, team.leadId],
    )
    this.events.emit('team.updated', team)
    return team
  }

  async upsertPerson(input: Person): Promise<Person> {
    const previous = await this.getPerson(input.id)
    const change = await this.followMerge(personSchema.parse(input), previous)
    await this.pool.query(
      `INSERT INTO people (id, name, preferred_name, work_email, position_id, team_id, leader_id, status, start_date,
         end_date, seniority_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (id) DO UPDATE SET name = $2, preferred_name = $3, work_email = $4, position_id = $5,
         team_id = $6, leader_id = $7, status = $8, start_date = $9, end_date = $10,
         seniority_id = CASE WHEN $12 THEN $11 ELSE people.seniority_id END, updated_at = now()`,
      [
        change.id,
        change.name,
        change.preferredName,
        change.workEmail,
        change.positionId,
        change.teamId,
        change.leaderId,
        change.status,
        change.startDate,
        change.endDate,
        change.seniorityId ?? null,
        change.seniorityId !== undefined,
      ],
    )
    const person = (await this.getPerson(input.id)) as Person
    if (!previous) this.events.emit('person.created', person)
    else this.events.emit('person.updated', person)
    if (person.status === 'offboarded' && previous?.status !== 'offboarded') {
      this.events.emit('person.offboarded', person)
    }
    return person
  }

  async announce(personIds: readonly string[]): Promise<void> {
    for (const id of personIds) {
      const person = await this.getPerson(id)
      if (person) this.events.emit('person.updated', person)
    }
  }

  private async followMerge(change: Person, previous: Person | undefined): Promise<Person> {
    if (!change.positionId) return change
    const { rows } = await this.pool.query<{ id: string; seniority_id: string | null }>(
      `WITH RECURSIVE chain AS (
         SELECT id, merged_into, merged_seniority_id AS seniority_id, 0 AS depth FROM positions WHERE id = $1
         UNION ALL
         SELECT p.id, p.merged_into, coalesce(chain.seniority_id, p.merged_seniority_id), chain.depth + 1
         FROM positions p JOIN chain ON p.id = chain.merged_into WHERE chain.depth < 50
       )
       SELECT id, seniority_id FROM chain WHERE merged_into IS NULL AND depth > 0`,
      [change.positionId],
    )
    const kept = rows[0]
    if (!kept) return change
    return {
      ...change,
      positionId: kept.id,
      seniorityId: change.seniorityId ?? previous?.seniorityId ?? kept.seniority_id,
    }
  }

  async getPerson(id: string): Promise<Person | undefined> {
    const { rows } = await this.pool.query<PersonRow>(`${personSelect} WHERE p.id = $1`, [id])
    return rows[0] ? personFromRow(rows[0]) : undefined
  }

  async listPeople(filter: PeopleFilter = {}): Promise<Person[]> {
    const { rows } = await this.pool.query<PersonRow>(
      `${personSelect}
       WHERE ($1::uuid IS NULL OR p.team_id = $1) AND ($2::text IS NULL OR p.status = $2)
       ORDER BY p.name`,
      [filter.teamId ?? null, filter.status ?? null],
    )
    return rows.map(personFromRow)
  }

  async listTeams(): Promise<Team[]> {
    const { rows } = await this.pool.query<{
      id: string
      name: string
      parent_id: string | null
      lead_id: string | null
    }>('SELECT id, name, parent_id, lead_id FROM teams ORDER BY name, id')
    return rows.map((row) => ({ id: row.id, name: row.name, parentId: row.parent_id, leadId: row.lead_id }))
  }

  async listPositions(): Promise<Position[]> {
    const { rows } = await this.pool.query<{
      id: string
      title: string
      level: string | null
      track: Position['track']
      archived: boolean
      merged_into: string | null
      former_names: NonNullable<Position['formerNames']>
    }>(
      `SELECT id, title, level, track, archived_at IS NOT NULL AS archived, merged_into, former_names
       FROM positions ORDER BY title, id`,
    )
    return showMerges(
      rows.map(({ former_names, merged_into, ...row }) => ({
        ...row,
        mergedInto: merged_into,
        formerNames: former_names,
      })),
    )
  }

  async listSeniorities(): Promise<Seniority[]> {
    const { rows } = await this.pool.query<Seniority>(
      'SELECT id, name, rank, archived_at IS NOT NULL AS archived FROM seniorities ORDER BY rank, name',
    )
    return rows
  }

  async reportingLines(): Promise<ReportingLines> {
    const { rows } = await this.pool.query<{ id: string; leader_id: string | null }>(
      'SELECT id, leader_id FROM people',
    )
    return new Map(rows.map((row) => [row.id, row.leader_id]))
  }

  async directReports(personId: string): Promise<Person[]> {
    const ids = new Set(directReports(personId, await this.reportingLines()))
    return (await this.listPeople()).filter((person) => ids.has(person.id))
  }

  async chainAbove(personId: string): Promise<Person[]> {
    const chain = chainAbove(personId, await this.reportingLines())
    const people = new Map((await this.listPeople()).map((person) => [person.id, person]))
    return chain.flatMap((id) => {
      const person = people.get(id)
      return person ? [person] : []
    })
  }

  async isLeaderOf(leaderId: string, personId: string): Promise<boolean> {
    return isLeaderOf(leaderId, personId, await this.reportingLines())
  }

  async appendEvent(input: Omit<TimelineEvent, 'id'> & { id?: string }): Promise<TimelineEvent> {
    const event = timelineEventSchema.parse({ ...input, id: input.id ?? randomUUID() })
    const { rows } = await this.pool.query<EventRow>(
      `INSERT INTO timeline_events (id, person_id, type, occurred_at, source, tier, summary, ref)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (id) DO NOTHING
       RETURNING *`,
      [
        event.id,
        event.personId,
        event.type,
        event.occurredAt,
        event.source,
        event.tier,
        event.summary,
        event.ref,
      ],
    )
    const stored = rows[0] ? eventFromRow(rows[0]) : event
    if (rows[0]) this.events.emit('timeline.appended', stored)
    return stored
  }

  async listEvents(viewer: Viewer, personId: string): Promise<TimelineEvent[]> {
    const { rows } = await this.pool.query<EventRow>(
      'SELECT * FROM timeline_events WHERE person_id = $1 ORDER BY occurred_at DESC',
      [personId],
    )
    const given = await this.pool.query<{ ref: string }>(
      `SELECT DISTINCT 'conversation:' || conversation_id AS ref FROM conversation_feedbacks
       WHERE giver_id = $1 AND receiver_id = $2`,
      [viewer.personId, personId],
    )
    return visibleEvents(
      viewer,
      personId,
      rows.map(eventFromRow),
      await this.reportingLines(),
      new Set(given.rows.map((row) => row.ref)),
    )
  }

  async writeField(personId: string, field: string, value: string | null): Promise<void> {
    await this.storeField(this.pool, this.fieldRef(personId, field), personId, value)
  }

  async fieldsChangedByPerson(): Promise<Set<string>> {
    const { rows } = await this.pool.query<{ person_id: string; ref: string }>(
      "SELECT DISTINCT person_id, ref FROM timeline_events WHERE type = 'contact_updated' AND ref LIKE 'person_field:%'",
    )
    return new Set(rows.map((row) => `${row.person_id}:${row.ref.slice('person_field:'.length)}`))
  }

  async readField(viewer: Viewer, personId: string, field: string, purpose: string): Promise<string | null> {
    const ref = this.fieldRef(personId, field)
    const vault = this.requireVault()
    const reader = { personId: viewer.personId, purpose }
    if (!canRead(viewer, personId, ref.tier, await this.reportingLines())) {
      await vault.denied(reader, ref)
      throw new FieldReadDenied(field)
    }
    const { rows } = await this.pool.query<{ ciphertext: Buffer }>(
      'SELECT ciphertext FROM person_fields WHERE person_id = $1 AND field = $2',
      [personId, field],
    )
    return rows[0] ? vault.readOne(reader, { ...ref, sealed: rows[0].ciphertext }) : null
  }

  async reviseField(
    viewer: Viewer,
    personId: string,
    field: string,
    purpose: string,
    revise: (current: string | null) => string | null,
  ): Promise<string | null> {
    const ref = this.fieldRef(personId, field)
    const vault = this.requireVault()
    const reader = { personId: viewer.personId, purpose }
    if (!canRead(viewer, personId, ref.tier, await this.reportingLines())) {
      await vault.denied(reader, ref)
      throw new FieldReadDenied(field)
    }
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
        `person_fields:${personId}:${field}`,
      ])
      const { rows } = await client.query<{ ciphertext: Buffer }>(
        'SELECT ciphertext FROM person_fields WHERE person_id = $1 AND field = $2',
        [personId, field],
      )
      const current = rows[0] ? await vault.readOne(reader, { ...ref, sealed: rows[0].ciphertext }) : null
      const next = revise(current)
      if (next !== current) await this.storeField(client, ref, personId, next)
      await client.query('COMMIT')
      return next
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  async readFieldOfMany(
    viewer: Viewer,
    personIds: readonly string[],
    field: string,
    purpose: string,
  ): Promise<Map<string, string | null>> {
    const values = new Map<string, string | null>()
    if (personIds.length === 0) return values
    const vault = this.requireVault()
    const reader = { personId: viewer.personId, purpose }
    const lines = await this.reportingLines()
    const allowed: string[] = []
    for (const personId of personIds) {
      const ref = this.fieldRef(personId, field)
      if (canRead(viewer, personId, ref.tier, lines)) allowed.push(personId)
      else {
        await vault.denied(reader, ref)
        values.set(personId, null)
      }
    }
    if (allowed.length === 0) return values
    const { rows } = await this.pool.query<{ person_id: string; ciphertext: Buffer }>(
      'SELECT person_id, ciphertext FROM person_fields WHERE person_id = ANY($1::uuid[]) AND field = $2',
      [allowed, field],
    )
    const sealed = new Map(rows.map((row) => [row.person_id, row.ciphertext]))
    const opened = await vault.read(
      reader,
      allowed.map((personId) => ({
        ...this.fieldRef(personId, field),
        sealed: sealed.get(personId) ?? null,
      })),
    )
    allowed.forEach((personId, index) => {
      values.set(personId, opened[index] ?? null)
    })
    return values
  }

  async readFieldAsAgent(
    agent: string,
    personId: string,
    field: string,
    purpose: string,
  ): Promise<string | null> {
    const ref = this.fieldRef(personId, field)
    const vault = this.requireVault()
    const reader = { agent, purpose }
    if (!canAgentRead(agent, field)) {
      await vault.denied(reader, ref)
      throw new FieldReadDenied(field)
    }
    const { rows } = await this.pool.query<{ ciphertext: Buffer }>(
      'SELECT ciphertext FROM person_fields WHERE person_id = $1 AND field = $2',
      [personId, field],
    )
    return rows[0] ? vault.readOne(reader, { ...ref, sealed: rows[0].ciphertext }) : null
  }

  async readFieldOfManyAsAgent(
    agent: string,
    personIds: readonly string[],
    field: string,
    purpose: string,
  ): Promise<Map<string, string | null>> {
    const values = new Map<string, string | null>()
    if (personIds.length === 0) return values
    const vault = this.requireVault()
    const reader = { agent, purpose }
    if (!canAgentRead(agent, field)) {
      await vault.denied(reader, this.fieldRef(personIds[0] as string, field))
      throw new FieldReadDenied(field)
    }
    const { rows } = await this.pool.query<{ person_id: string; ciphertext: Buffer }>(
      'SELECT person_id, ciphertext FROM person_fields WHERE person_id = ANY($1::uuid[]) AND field = $2',
      [personIds, field],
    )
    const opened = await vault.read(
      reader,
      rows.map((row) => ({ ...this.fieldRef(row.person_id, field), sealed: row.ciphertext })),
    )
    rows.forEach((row, index) => {
      values.set(row.person_id, opened[index] ?? null)
    })
    return values
  }

  private async storeField(
    db: Pick<Pool, 'query'>,
    ref: SealedRef,
    personId: string,
    value: string | null,
  ): Promise<void> {
    if (value === null) {
      await db.query('DELETE FROM person_fields WHERE person_id = $1 AND field = $2', [personId, ref.field])
      return
    }
    const sealed = await this.requireVault().sealBytes(ref, value)
    await db.query(
      `INSERT INTO person_fields (person_id, field, tier, key_id, ciphertext) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (person_id, field) DO UPDATE SET tier = $3, key_id = $4, ciphertext = $5, updated_at = now()`,
      [personId, ref.field, ref.tier, envelopeKeyId(sealed), sealed],
    )
  }

  private fieldRef(personId: string, field: string): SealedRef {
    const tier = personFieldTier(field)
    if (!tier) throw new UnknownField(field)
    return { subject: { kind: 'person', id: personId }, field, tier }
  }

  private requireVault(): FieldVault {
    if (!this.vault) throw new Error('field encryption is not configured')
    return this.vault
  }
}
