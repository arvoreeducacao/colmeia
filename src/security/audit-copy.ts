import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import { PutObjectCommand, type S3Client } from '@aws-sdk/client-s3'
import type { Pool } from '../db/pool.js'

export type AuditStorage = { put(key: string, body: Buffer): Promise<void> }

export type AuditCopyConfig = { bucket: string; region: string }

type QueuedRow = {
  id: string
  source: string
  change: string
  record: Record<string, unknown>
  queued_at: Date
}

export const AUDIT_COPY_UP_TO_DATE = 'audit copy is up to date'

const COPY_EVERY_MS = 60_000
const BATCH_ROWS = 5_000
const PUT_LIMIT_MS = 30_000
const CODE = /^[\w:.-]{1,80}$/
const PHONE_REF = /^whatsapp:/
const LISTENING_REF = 'slack:listening'

const compress = promisify(gzip)

export function auditCopyConfigOf(env: NodeJS.ProcessEnv): AuditCopyConfig | null {
  const { AUDIT_COPY_BUCKET, AWS_REGION } = env
  if (!AUDIT_COPY_BUCKET) return null
  if (!AWS_REGION) throw new Error('AUDIT_COPY_BUCKET needs AWS_REGION')
  return { bucket: AUDIT_COPY_BUCKET, region: AWS_REGION }
}

export function createS3AuditStorage(bucket: string, client: Pick<S3Client, 'send'>): AuditStorage {
  return {
    async put(key, body) {
      await client.send(
        new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: 'application/gzip' }),
        { abortSignal: AbortSignal.timeout(PUT_LIMIT_MS) },
      )
    },
  }
}

const codeOnly = (value: unknown) => (typeof value === 'string' && !CODE.test(value) ? 'other' : value)

function lineOf(row: QueuedRow): string | null {
  const record = { ...row.record }
  if (record.subject_ref === LISTENING_REF) return null
  if (typeof record.subject_ref === 'string' && PHONE_REF.test(record.subject_ref))
    record.subject_ref = 'whatsapp'
  for (const name of ['purpose', 'subject_ref', 'action', 'agent', 'field'])
    if (name in record) record[name] = codeOnly(record[name])
  return JSON.stringify({
    copyId: row.id,
    source: row.source,
    change: row.change,
    queuedAt: row.queued_at.toISOString(),
    record,
  })
}

const keyOf = (at: Date, first: string, last: string) => {
  const stamp = at.toISOString()
  return `v1/${stamp.slice(0, 10).replaceAll('-', '/')}/${stamp.slice(11, 19).replaceAll(':', '')}-${first}-${last}-${randomUUID()}.ndjson.gz`
}

export class AuditCopy {
  constructor(
    private readonly deps: {
      pool: Pool
      storage: AuditStorage
      now?: () => Date
      batchRows?: number
      log?: (line: string) => void
    },
  ) {}

  async activate(): Promise<void> {
    const client = await this.deps.pool.connect()
    try {
      await client.query('BEGIN')
      const { rows } = await client.query<{ active: boolean; started_at: Date | null }>(
        'SELECT active, started_at FROM audit_copy_state FOR UPDATE',
      )
      if (!rows[0]?.active) {
        const sources = await client.query<{ source: string }>(
          'SELECT source FROM audit_copy_sources ORDER BY source',
        )
        const names = sources.rows.map((row) => client.escapeIdentifier(row.source))
        await client.query(`LOCK TABLE ${names.join(', ')} IN SHARE ROW EXCLUSIVE MODE`)
        for (const [index, { source }] of sources.rows.entries())
          await client.query(
            `INSERT INTO audit_copy_queue (source, change, record)
             SELECT $1, 'snapshot', audit_copy_pick(to_jsonb(kept), listed.columns)
             FROM ${names[index]} kept, audit_copy_sources listed WHERE listed.source = $1`,
            [source],
          )
        await client.query('UPDATE audit_copy_state SET active = true, started_at = now()')
      }
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined)
      throw error
    } finally {
      client.release()
    }
  }

  async run(): Promise<void> {
    const batchRows = this.deps.batchRows ?? BATCH_ROWS
    let copied = batchRows
    while (copied === batchRows) copied = await this.copyBatch(batchRows)
    ;(this.deps.log ?? console.log)(AUDIT_COPY_UP_TO_DATE)
  }

  start(everyMs = COPY_EVERY_MS): void {
    let active = false
    let running = false
    const tick = async () => {
      if (running) return
      running = true
      try {
        if (!active) await this.activate()
        active = true
        await this.run()
      } catch (error) {
        console.error('audit copy failed', error instanceof Error ? error.message : error)
      } finally {
        running = false
      }
    }
    void tick()
    setInterval(() => void tick(), everyMs).unref()
  }

  private async copyBatch(batchRows: number): Promise<number> {
    const { pool, storage } = this.deps
    const { rows } = await pool.query<QueuedRow>(
      'SELECT id, source, change, record, queued_at FROM audit_copy_queue ORDER BY id LIMIT $1',
      [batchRows],
    )
    const first = rows[0]
    const last = rows.at(-1)
    if (!first || !last) return 0
    const lines = rows.map(lineOf).filter((line) => line !== null)
    if (lines.length > 0)
      await storage.put(
        keyOf(this.deps.now?.() ?? new Date(), first.id, last.id),
        await compress(`${lines.join('\n')}\n`),
      )
    await pool.query('DELETE FROM audit_copy_queue WHERE id = ANY($1::bigint[])', [rows.map((row) => row.id)])
    return rows.length
  }
}

export async function pauseAuditCopy(pool: Pool): Promise<void> {
  await pool.query('UPDATE audit_copy_state SET active = false WHERE active')
}
