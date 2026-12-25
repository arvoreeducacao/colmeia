import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CoreStore } from '../core/store.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { exampleOrg, examplePeopleIds } from './fixtures.js'
import { exampleRoomId } from './office-fixtures.js'
import { inMemoryRoomHolds, PostgresRoomHolds, type RoomHold, type RoomHoldStore } from './room-holds.js'

const at = (time: string, date = '2026-12-15') => `${date}T${time}:00.000Z`
const hold = (eventId: string, from: string, to: string, person = 'diego'): RoomHold => ({
  eventId,
  roomId: exampleRoomId(4, 1),
  personId: examplePeopleIds[person] as string,
  startsAt: from,
  endsAt: to,
})

function behaves(open: () => RoomHoldStore) {
  it('keeps one hold per booking, finds the ones of a day and forgets the old ones', async () => {
    const holds = open()
    await holds.keep(hold('second', at('15:00'), at('16:00')))
    await holds.keep(hold('first', at('09:00'), at('10:00'), 'nina'))
    await holds.keep(hold('tomorrow', at('09:00', '2026-12-16'), at('10:00', '2026-12-16')))
    await holds.keep(hold('second', at('15:30'), at('16:30')))

    const day = () => holds.between(at('03:00'), at('03:00', '2026-12-16'))
    expect(await day()).toEqual([
      hold('first', at('09:00'), at('10:00'), 'nina'),
      hold('second', at('15:30'), at('16:30')),
    ])

    await holds.drop('second')
    await holds.dropEndedBefore(at('12:00'))
    expect(await day()).toEqual([])
    expect(await holds.between(at('00:00'), at('23:00', '2026-12-16'))).toHaveLength(1)
  })
}

describe('room holds in memory', () => {
  behaves(() => inMemoryRoomHolds())
})

describe.skipIf(!testDatabaseUrl)('room holds on PostgreSQL', () => {
  let holds: PostgresRoomHolds
  let close: () => Promise<void>

  beforeAll(async () => {
    const db = await openTestDatabase()
    close = db.close
    const core = new CoreStore(db.pool)
    for (const person of exampleOrg.people)
      await core.upsertPerson({ ...person, teamId: null, positionId: null, leaderId: null })
    holds = new PostgresRoomHolds(db.pool)
  })

  afterAll(async () => {
    await close()
  })

  behaves(() => holds)
})
