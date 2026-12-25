import type pg from 'pg'
import type { Pool } from '../db/pool.js'
import {
  decideLeave,
  decideSeat,
  type OccupantOf,
  type SeatDecision,
  type SeatRefusal,
  seatInPlan,
} from './my-desk.js'
import type { ZoneKind } from './office.js'
import { emptyOfficePlan, type OfficePlan, type PlanDesk, type PlanFloor, type PlanIsland } from './plan.js'

export type SavePlanResult = { status: 'saved'; plan: OfficePlan } | { status: 'stale'; revision: number }

export type SeatChange = { personId: string; deskId: string | null; occupantOf: OccupantOf }
export type SeatResult = { status: 'seated' | SeatRefusal; revision: number }

export type OfficePlanRepository = {
  read(): Promise<OfficePlan>
  save(plan: OfficePlan, editorId: string): Promise<SavePlanResult>
  seat(change: SeatChange): Promise<SeatResult>
}

const seatStatus = (decision: SeatDecision): SeatResult['status'] =>
  decision === 'move' || decision === 'unchanged' ? 'seated' : decision

export function inMemoryOfficePlans(initial: OfficePlan = emptyOfficePlan): OfficePlanRepository {
  let current = structuredClone(initial)
  return {
    read: async () => structuredClone(current),
    save: async (plan) => {
      if (plan.revision !== current.revision) return { status: 'stale', revision: current.revision }
      current = { ...structuredClone(plan), revision: current.revision + 1 }
      return { status: 'saved', plan: structuredClone(current) }
    },
    seat: async ({ personId, deskId, occupantOf }) => {
      const desks = current.floors.flatMap((floor) => floor.islands.flatMap((island) => island.desks))
      const decision =
        deskId === null
          ? decideLeave(desks.some((desk) => desk.personId === personId))
          : decideSeat(
              personId,
              desks.find((desk) => desk.id === deskId),
              occupantOf,
            )
      if (decision === 'move')
        current = { ...seatInPlan(current, personId, deskId), revision: current.revision + 1 }
      return { status: seatStatus(decision), revision: current.revision }
    },
  }
}

type Box = { x: number; y: number; width: number; height: number }
type FloorRow = { id: string; name: string; width: number; height: number }
type RoomRow = Box & {
  id: string
  floor_id: string
  name: string
  capacity: number
  equipment: string[]
  calendar_id: string | null
}
type ZoneRow = Box & { id: string; floor_id: string; kind: ZoneKind; label: string | null }
type IslandRow = {
  id: string
  floor_id: string
  team_name: string
  x: number
  y: number
  grid_rows: number
  grid_columns: number
  head_desk: boolean
}
type DeskRow = {
  id: string
  island_id: string
  grid_row: number
  grid_column: number
  label: string
  note: string | null
  person_id: string | null
}

function groupBy<T, K extends keyof T>(rows: T[], key: K): Map<T[K], T[]> {
  const groups = new Map<T[K], T[]>()
  for (const row of rows) groups.set(row[key], [...(groups.get(row[key]) ?? []), row])
  return groups
}

async function insertRows(
  client: pg.PoolClient,
  table: string,
  columns: { name: string; type: string }[],
  rows: unknown[][],
): Promise<void> {
  if (rows.length === 0) return
  const names = columns.map((column) => column.name).join(', ')
  const arrays = columns.map((column, index) => `$${index + 1}::${column.type}[]`).join(', ')
  await client.query(
    `INSERT INTO ${table} (${names}) SELECT * FROM unnest(${arrays})`,
    columns.map((_, index) => rows.map((row) => row[index])),
  )
}

async function lockPlan(client: pg.PoolClient): Promise<number> {
  await client.query(
    'INSERT INTO office_plan (singleton, revision) VALUES (true, 0) ON CONFLICT (singleton) DO NOTHING',
  )
  const { rows } = await client.query<{ revision: number }>('SELECT revision FROM office_plan FOR UPDATE')
  return rows[0]?.revision ?? 0
}

async function bumpRevision(client: pg.PoolClient, editorId: string): Promise<number> {
  const { rows } = await client.query<{ revision: number }>(
    'UPDATE office_plan SET revision = revision + 1, updated_by = $1, updated_at = now() RETURNING revision',
    [editorId],
  )
  return rows[0]?.revision ?? 0
}

async function leaveDecision(client: pg.PoolClient, personId: string): Promise<SeatDecision> {
  const { rowCount } = await client.query('SELECT 1 FROM office_seats WHERE person_id = $1', [personId])
  return decideLeave((rowCount ?? 0) > 0)
}

async function seatDecision(
  client: pg.PoolClient,
  personId: string,
  deskId: string,
  occupantOf: OccupantOf,
): Promise<SeatDecision> {
  const { rows } = await client.query<{ note: string | null; person_id: string | null }>(
    `SELECT d.note, s.person_id
     FROM office_desks d LEFT JOIN office_seats s ON s.desk_id = d.id
     WHERE d.id = $1`,
    [deskId],
  )
  const row = rows[0]
  return decideSeat(personId, row ? { note: row.note, personId: row.person_id } : undefined, occupantOf)
}

export class PostgresOfficePlans implements OfficePlanRepository {
  constructor(private readonly pool: Pool) {}

  async read(): Promise<OfficePlan> {
    const [revision, floors, rooms, zones, islands, desks] = await Promise.all([
      this.pool.query<{ revision: number }>('SELECT revision FROM office_plan'),
      this.pool.query<FloorRow>('SELECT id, name, width, height FROM office_floors ORDER BY sort_order'),
      this.pool.query<RoomRow>(
        'SELECT id, floor_id, name, capacity, equipment, calendar_id, x, y, width, height FROM office_rooms ORDER BY sort_order',
      ),
      this.pool.query<ZoneRow>(
        'SELECT id, floor_id, kind, label, x, y, width, height FROM office_zones ORDER BY sort_order',
      ),
      this.pool.query<IslandRow>(
        'SELECT id, floor_id, team_name, x, y, grid_rows, grid_columns, head_desk FROM office_islands ORDER BY sort_order',
      ),
      this.pool.query<DeskRow>(
        `SELECT d.id, d.island_id, d.grid_row, d.grid_column, d.label, d.note, s.person_id
         FROM office_desks d LEFT JOIN office_seats s ON s.desk_id = d.id
         ORDER BY d.grid_row, d.grid_column`,
      ),
    ])
    const roomsByFloor = groupBy(rooms.rows, 'floor_id')
    const zonesByFloor = groupBy(zones.rows, 'floor_id')
    const islandsByFloor = groupBy(islands.rows, 'floor_id')
    const desksByIsland = groupBy(desks.rows, 'island_id')
    return {
      revision: revision.rows[0]?.revision ?? 0,
      floors: floors.rows.map(
        (floor): PlanFloor => ({
          ...floor,
          rooms: (roomsByFloor.get(floor.id) ?? []).map(
            ({ floor_id: _, calendar_id: calendarId, ...room }) => ({
              ...room,
              calendarId,
            }),
          ),
          zones: (zonesByFloor.get(floor.id) ?? []).map(({ floor_id: _, ...zone }) => zone),
          islands: (islandsByFloor.get(floor.id) ?? []).map(
            (island): PlanIsland => ({
              id: island.id,
              label: island.team_name,
              x: island.x,
              y: island.y,
              rows: island.grid_rows,
              columns: island.grid_columns,
              headDesk: island.head_desk,
              desks: (desksByIsland.get(island.id) ?? []).map(
                (desk): PlanDesk => ({
                  id: desk.id,
                  row: desk.grid_row,
                  column: desk.grid_column,
                  label: desk.label,
                  note: desk.note,
                  personId: desk.person_id,
                }),
              ),
            }),
          ),
        }),
      ),
    }
  }

  async save(plan: OfficePlan, editorId: string): Promise<SavePlanResult> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const revision = await lockPlan(client)
      if (revision !== plan.revision) {
        await client.query('ROLLBACK')
        return { status: 'stale', revision }
      }
      await client.query('DELETE FROM office_floors')
      await this.insertPlan(client, plan)
      await bumpRevision(client, editorId)
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
    return { status: 'saved', plan: await this.read() }
  }

  async seat({ personId, deskId, occupantOf }: SeatChange): Promise<SeatResult> {
    const client = await this.pool.connect()
    try {
      await client.query('BEGIN')
      const revision = await lockPlan(client)
      const decision =
        deskId === null
          ? await leaveDecision(client, personId)
          : await seatDecision(client, personId, deskId, occupantOf)
      if (decision !== 'move') {
        await client.query('ROLLBACK')
        return { status: seatStatus(decision), revision }
      }
      await client.query('DELETE FROM office_seats WHERE person_id = $1 OR desk_id = $2', [personId, deskId])
      if (deskId) {
        await client.query('INSERT INTO office_seats (desk_id, person_id) VALUES ($1, $2)', [
          deskId,
          personId,
        ])
      }
      const next = await bumpRevision(client, personId)
      await client.query('COMMIT')
      return { status: 'seated', revision: next }
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }

  private async insertPlan(client: pg.PoolClient, plan: OfficePlan): Promise<void> {
    const box = [
      { name: 'x', type: 'int' },
      { name: 'y', type: 'int' },
      { name: 'width', type: 'int' },
      { name: 'height', type: 'int' },
    ]
    await insertRows(
      client,
      'office_floors',
      [
        { name: 'id', type: 'uuid' },
        { name: 'name', type: 'text' },
        { name: 'sort_order', type: 'int' },
        { name: 'width', type: 'int' },
        { name: 'height', type: 'int' },
      ],
      plan.floors.map((floor, index) => [floor.id, floor.name, index, floor.width, floor.height]),
    )
    const floorRows = <T>(pick: (floor: PlanFloor) => T[]) =>
      plan.floors.flatMap((floor) => pick(floor).map((item, index) => ({ floor, item, index })))
    for (const { floor, item: room, index } of floorRows((floor) => floor.rooms)) {
      await client.query(
        `INSERT INTO office_rooms (id, floor_id, sort_order, name, capacity, equipment, calendar_id, x, y, width, height)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          room.id,
          floor.id,
          index,
          room.name,
          room.capacity,
          room.equipment,
          room.calendarId,
          room.x,
          room.y,
          room.width,
          room.height,
        ],
      )
    }
    await insertRows(
      client,
      'office_zones',
      [
        { name: 'id', type: 'uuid' },
        { name: 'floor_id', type: 'uuid' },
        { name: 'sort_order', type: 'int' },
        { name: 'kind', type: 'text' },
        { name: 'label', type: 'text' },
        ...box,
      ],
      floorRows((floor) => floor.zones).map(({ floor, item: zone, index }) => [
        zone.id,
        floor.id,
        index,
        zone.kind,
        zone.label,
        zone.x,
        zone.y,
        zone.width,
        zone.height,
      ]),
    )
    const islands = floorRows((floor) => floor.islands)
    await insertRows(
      client,
      'office_islands',
      [
        { name: 'id', type: 'uuid' },
        { name: 'floor_id', type: 'uuid' },
        { name: 'sort_order', type: 'int' },
        { name: 'team_name', type: 'text' },
        { name: 'x', type: 'int' },
        { name: 'y', type: 'int' },
        { name: 'grid_rows', type: 'int' },
        { name: 'grid_columns', type: 'int' },
        { name: 'head_desk', type: 'boolean' },
      ],
      islands.map(({ floor, item: island, index }) => [
        island.id,
        floor.id,
        index,
        island.label,
        island.x,
        island.y,
        island.rows,
        island.columns,
        island.headDesk,
      ]),
    )
    const desks = islands.flatMap(({ item: island }) => island.desks.map((desk) => ({ island, desk })))
    await insertRows(
      client,
      'office_desks',
      [
        { name: 'id', type: 'uuid' },
        { name: 'island_id', type: 'uuid' },
        { name: 'grid_row', type: 'int' },
        { name: 'grid_column', type: 'int' },
        { name: 'label', type: 'text' },
        { name: 'note', type: 'text' },
      ],
      desks.map(({ island, desk }) => [desk.id, island.id, desk.row, desk.column, desk.label, desk.note]),
    )
    await insertRows(
      client,
      'office_seats',
      [
        { name: 'desk_id', type: 'uuid' },
        { name: 'person_id', type: 'uuid' },
      ],
      desks.flatMap(({ desk }) => (desk.personId ? [[desk.id, desk.personId]] : [])),
    )
  }
}
