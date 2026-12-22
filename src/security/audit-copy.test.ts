import { randomUUID } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { ReadAudit } from './audit.js'
import { AuditCopy, auditCopyConfigOf, createS3AuditStorage, pauseAuditCopy } from './audit-copy.js'
import { auditFields, auditRecordOf } from './audit-fields.js'

type Line = { copyId: string; source: string; change: string; record: Record<string, unknown> }

const linesOf = (bodies: Buffer[]): Line[] =>
  bodies.flatMap((body) =>
    gunzipSync(body)
      .toString()
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Line),
  )

describe('the configuration of the audit copy', () => {
  it('is off without a bucket and needs the region with one', () => {
    expect(auditCopyConfigOf({})).toBeNull()
    expect(() => auditCopyConfigOf({ AUDIT_COPY_BUCKET: 'copies' })).toThrow('AWS_REGION')
    expect(auditCopyConfigOf({ AUDIT_COPY_BUCKET: 'copies', AWS_REGION: 'us-east-1' })).toEqual({
      bucket: 'copies',
      region: 'us-east-1',
    })
  })

  it('writes one object and asks for nothing else', async () => {
    const sent: unknown[] = []
    const client = { send: async (command: { input: unknown }) => void sent.push(command.input) }
    await createS3AuditStorage('copies', client as never).put('v1/a', Buffer.from('x'))
    expect(sent).toEqual([
      { Bucket: 'copies', Key: 'v1/a', Body: Buffer.from('x'), ContentType: 'application/gzip' },
    ])
  })
})

describe.skipIf(!testDatabaseUrl)('the audit copy', () => {
  let pool: Pool
  let close: () => Promise<void>
  let bodies: Buffer[]
  let keys: string[]
  let logs: string[]
  let broken: boolean
  let copy: AuditCopy

  const read = (purpose = 'person_page') =>
    new ReadAudit(pool).record([
      {
        reader: { personId: randomUUID(), purpose },
        subject: { kind: 'person', id: randomUUID() },
        field: 'salary',
        tier: 'restricted',
        allowed: true,
      },
    ])
  const act = (subjectRef: string) =>
    pool.query(
      `INSERT INTO agent_actions (id, agent, action, subject_ref, input, output, error)
       VALUES ($1, 'screening', 'read', $2, '{"text":"secret words"}', '{"text":"secret words"}', 'secret words')`,
      [randomUUID(), subjectRef],
    )
  const queued = async () => Number((await pool.query('SELECT count(*) FROM audit_copy_queue')).rows[0].count)

  beforeEach(async () => {
    ;({ pool, close } = await openTestDatabase())
    bodies = []
    keys = []
    logs = []
    broken = false
    copy = new AuditCopy({
      pool,
      batchRows: 2,
      now: () => new Date('2027-01-05T13:14:15Z'),
      log: (line) => void logs.push(line),
      storage: {
        async put(key, body) {
          if (broken) throw new Error('storage down')
          keys.push(key)
          bodies.push(body)
        },
      },
    })
  })

  afterEach(() => close())

  it('queues nothing while it is off', async () => {
    await read()
    expect(await queued()).toBe(0)
  })

  it('starts with what already exists, once, and then follows each change', async () => {
    await read()
    await copy.activate()
    await copy.activate()
    await read()
    await pool.query('UPDATE read_audit SET allowed = false')
    await pool.query('DELETE FROM read_audit')
    await copy.run()
    expect(linesOf(bodies).map((line) => line.change)).toEqual([
      'snapshot',
      'insert',
      'update',
      'update',
      'delete',
      'delete',
    ])
    expect(keys[0]).toMatch(/^v1\/2027\/01\/05\/131415-\d+-\d+-[0-9a-f-]{36}\.ndjson\.gz$/)
    expect(await queued()).toBe(0)
    expect(logs).toEqual(['audit copy is up to date'])
  })

  it('records that a table was emptied', async () => {
    await copy.activate()
    await pool.query('TRUNCATE read_audit')
    await copy.run()
    expect(linesOf(bodies)).toMatchObject([{ source: 'read_audit', change: 'truncate', record: {} }])
  })

  it('leaves out content, phone references, free text and the listening channel', async () => {
    await copy.activate()
    await act('application:1')
    await act('whatsapp:0a1b2c')
    await act('slack:listening')
    await read('Ana asked me to look at this')
    await copy.run()
    const text = JSON.stringify(linesOf(bodies))
    expect(text).not.toMatch(/secret words|0a1b2c|slack:listening|Ana asked/)
    expect(linesOf(bodies).map((line) => line.record.subject_ref ?? line.record.purpose)).toEqual([
      'application:1',
      'whatsapp',
      'other',
    ])
  })

  it('keeps the rows and stays silent when the storage fails, and sends them later', async () => {
    await copy.activate()
    await read()
    broken = true
    await expect(copy.run()).rejects.toThrow('storage down')
    expect(logs).toEqual([])
    expect(await queued()).toBe(1)
    broken = false
    await copy.run()
    expect(linesOf(bodies)).toHaveLength(1)
    expect(await queued()).toBe(0)
  })

  it('stops queueing when it is turned off and takes a new picture when it is back', async () => {
    await copy.activate()
    await pauseAuditCopy(pool)
    await read()
    expect(await queued()).toBe(0)
    await copy.activate()
    expect(await queued()).toBe(1)
  })

  it('copies exactly the closed list of fields', async () => {
    const { rows } = await pool.query<{ source: string; columns: string[] }>(
      'SELECT source, columns FROM audit_copy_sources',
    )
    expect(Object.fromEntries(rows.map((row) => [row.source, [...row.columns].sort()]))).toEqual(
      Object.fromEntries(
        Object.entries(auditFields).map(([name, fields]) => [name, Object.keys(fields).sort()]),
      ),
    )
  })

  it('never lets a field or a table outside the list leave, even when the database sends it', async () => {
    await copy.activate()
    await pool.query(
      "UPDATE audit_copy_sources SET columns = columns || '{input,output,error}' WHERE source = 'agent_actions'",
    )
    await act('application:1')
    await pool.query(
      "INSERT INTO audit_copy_queue (source, change, record) VALUES ('people', 'insert', '{\"name\":\"Ana\"}')",
    )
    await copy.run()
    expect(linesOf(bodies).map((line) => line.source)).toEqual(['agent_actions'])
    expect(JSON.stringify(linesOf(bodies))).not.toMatch(/secret words|Ana|input|output|error/)
  })

  it('leaves a value out when it is not of the kind of its field', () => {
    expect(
      auditRecordOf('read_audit', {
        viewer_id: 'Ana Souza',
        allowed: 'yes',
        read_at: 'at noon',
        field: 'a b',
      }),
    ).toEqual({ viewer_id: 'other', allowed: 'other', read_at: 'other', field: 'other' })
    expect(auditRecordOf('listening_recipient_changes', { approved_by: [randomUUID(), 'Ana'] })).toEqual({
      approved_by: 'other',
    })
    expect(auditRecordOf('toString', {})).toBeNull()
  })

  it('copies only columns that exist', async () => {
    const { rows } = await pool.query(
      `SELECT s.source, c.name FROM audit_copy_sources s, unnest(s.columns) AS c (name)
       WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns i
         WHERE i.table_schema = current_schema() AND i.table_name = s.source AND i.column_name = c.name)`,
    )
    expect(rows).toEqual([])
  })
})
