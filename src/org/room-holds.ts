import type { Pool } from '../db/pool.js'

export type RoomHold = {
  eventId: string
  roomId: string
  personId: string
  startsAt: string
  endsAt: string
}

export type RoomHoldStore = {
  keep(hold: RoomHold): Promise<void>
  drop(eventId: string): Promise<void>
  dropEndedBefore(instant: string): Promise<void>
  between(from: string, to: string): Promise<RoomHold[]>
}

export function inMemoryRoomHolds(initial: readonly RoomHold[] = []): RoomHoldStore {
  const holds = new Map(initial.map((hold) => [hold.eventId, hold]))
  return {
    async keep(hold) {
      holds.set(hold.eventId, hold)
    },
    async drop(eventId) {
      holds.delete(eventId)
    },
    async dropEndedBefore(instant) {
      for (const hold of holds.values()) if (hold.endsAt < instant) holds.delete(hold.eventId)
    },
    async between(from, to) {
      return [...holds.values()]
        .filter((hold) => hold.startsAt < to && hold.endsAt > from)
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    },
  }
}

type HoldRow = { event_id: string; room_id: string; person_id: string; starts_at: Date; ends_at: Date }

export class PostgresRoomHolds implements RoomHoldStore {
  constructor(private readonly pool: Pool) {}

  async keep({ eventId, roomId, personId, startsAt, endsAt }: RoomHold): Promise<void> {
    await this.pool.query(
      `INSERT INTO office_room_holds (event_id, room_id, person_id, starts_at, ends_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (event_id) DO UPDATE
       SET room_id = excluded.room_id, person_id = excluded.person_id,
           starts_at = excluded.starts_at, ends_at = excluded.ends_at`,
      [eventId, roomId, personId, startsAt, endsAt],
    )
  }

  async drop(eventId: string): Promise<void> {
    await this.pool.query('DELETE FROM office_room_holds WHERE event_id = $1', [eventId])
  }

  async dropEndedBefore(instant: string): Promise<void> {
    await this.pool.query('DELETE FROM office_room_holds WHERE ends_at < $1', [instant])
  }

  async between(from: string, to: string): Promise<RoomHold[]> {
    const { rows } = await this.pool.query<HoldRow>(
      `SELECT event_id, room_id, person_id, starts_at, ends_at
       FROM office_room_holds
       WHERE starts_at < $2 AND ends_at > $1
       ORDER BY starts_at, event_id`,
      [from, to],
    )
    return rows.map((row) => ({
      eventId: row.event_id,
      roomId: row.room_id,
      personId: row.person_id,
      startsAt: row.starts_at.toISOString(),
      endsAt: row.ends_at.toISOString(),
    }))
  }
}
