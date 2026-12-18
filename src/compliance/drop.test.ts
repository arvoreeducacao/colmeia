import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { ListeningStore } from '../listening/store.js'
import { ComplianceStore } from './store.js'

const person = '00000000-0000-4000-8000-0000000000aa'
const oldCase = '00000000-0000-4000-8000-000000000001'
const newCase = '00000000-0000-4000-8000-000000000002'
const report = '00000000-0000-4000-8000-000000000003'
const audio = '00000000-0000-4000-8000-000000000004'

describe.skipIf(!testDatabaseUrl)('dropping the conduct cases the AI raised', () => {
  let pool: Pool
  let close: () => Promise<void>

  const insertCase = (id: string, createdAt: string) =>
    pool.query(
      `INSERT INTO compliance_cases (id, dedupe_key, opened_on, object_key, source, ciphertext, created_at)
       VALUES ($1, $4, '2026-12-18', $2, 'recorder', 'e2e1.x', $3)`,
      [id, `cases/${id}`, createdAt, `key-${id}`],
    )

  const envelope = (kind: string, id: string, field: string) =>
    pool.query(
      `INSERT INTO listening_envelopes (subject_kind, subject_id, field, holder_kind, holder_id, wrapped_key)
       VALUES ($1, $2, $3, 'recipient', $4, 'k')`,
      [kind, id, field, person],
    )

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    await pool.query(
      `INSERT INTO people (id, name, work_email, status) VALUES ($1, 'Rosa', 'rosa@example.com', 'active')`,
      [person],
    )
    await insertCase(oldCase, '2026-12-18T15:00:00Z')
    await insertCase(newCase, '2026-12-19T15:00:00Z')
    await pool.query(
      `INSERT INTO conduct_findings (id, dedupe_key, case_id, speaker_person_id, kind, held_at)
       VALUES (gen_random_uuid(), 'f-old', $1, $3, 'meeting', now()), (gen_random_uuid(), 'f-new', $2, $3, 'meeting', now())`,
      [oldCase, newCase, person],
    )
    await pool.query(
      `INSERT INTO compliance_audio (id, case_id, channel_key_id, object_key, byte_size, sha256, content_type, expires_at)
       VALUES ($1, $2, gen_random_uuid(), 'audio/x.bin', 1, 's', 'audio/webm', now())`,
      [audio, oldCase],
    )
    await pool.query(
      `INSERT INTO listening_reports (id, protocol, access_hash, channel, identified, content, received_on)
       VALUES ($1, 'P-1', 'h', 'web', false, 'e2e1.y', '2026-12-18')`,
      [report],
    )
    await envelope('case', oldCase, 'evidence')
    await envelope('case', oldCase, 'findings')
    await envelope('audio', audio, 'content')
    await envelope('case', newCase, 'evidence')
    await envelope('report', report, 'content')
  })

  afterAll(async () => {
    await close()
  })

  it('removes the cases, findings, audio and envelopes before the moment and leaves reports alone', async () => {
    const store = new ComplianceStore(pool)
    const dropped = await store.dropCreatedBefore('2026-12-19T00:00:00Z')
    expect(dropped.cases).toEqual([{ id: oldCase, objectKey: `cases/${oldCase}` }])
    expect(dropped.findings).toHaveLength(1)
    expect(dropped.audio).toEqual([{ id: audio, objectKey: 'audio/x.bin' }])
    expect(dropped.envelopes).toBe(3)

    const left = await pool.query<{ subject_id: string }>(
      'SELECT subject_id FROM listening_envelopes ORDER BY subject_id',
    )
    expect(left.rows.map((row) => row.subject_id)).toEqual([newCase, report])
    expect((await pool.query('SELECT 1 FROM conduct_findings')).rowCount).toBe(1)
    expect((await pool.query('SELECT 1 FROM compliance_audio')).rowCount).toBe(0)
    expect((await pool.query('SELECT 1 FROM listening_reports')).rowCount).toBe(1)

    expect((await store.dropCreatedBefore('2026-12-19T00:00:00Z')).cases).toEqual([])
  })

  it('lists reports by id, channel, status, day and message counts only', async () => {
    expect(await new ListeningStore(pool).ledger()).toEqual([
      { id: report, channel: 'web', status: 'received', receivedOn: '2026-12-18', messages: 0, replies: 0 },
    ])
  })
})
