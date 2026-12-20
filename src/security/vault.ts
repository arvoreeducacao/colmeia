import { createHmac, randomBytes } from 'node:crypto'
import type { SealedTier } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { type AuditEntry, ReadAudit, type Reader, type Subject } from './audit.js'
import { decodeEnvelope, FieldCipher, type FieldCipherOptions } from './cipher.js'
import type { KeyProvider } from './keys.js'
import type { RecentReads } from './recent-reads.js'

export type SealedRef = { subject: Subject; field: string; tier: SealedTier; scope?: string }

export type SealedRead = SealedRef & { sealed: string | Buffer | null }

const TEXT_PREFIX = 'enx1.'
const INDEX_KEY = 'blind_index'
const INDEX_KEY_TIER: SealedTier = 'personal'

const contextOf = (ref: SealedRef) =>
  [ref.subject.kind, ref.subject.id, ref.field, ...(ref.scope ? [ref.scope] : [])].join(':')

export const isSealedText = (value: string) => value.startsWith(TEXT_PREFIX)

export function envelopeKeyId(sealed: Buffer): string {
  return decodeEnvelope(sealed).keyId
}

async function loadIndexKey(pool: Pool, cipher: FieldCipher): Promise<Buffer> {
  const context = `security_keys:${INDEX_KEY}`
  const select = async () =>
    (await pool.query<{ sealed: Buffer }>('SELECT sealed FROM security_keys WHERE name = $1', [INDEX_KEY]))
      .rows[0]
  let row = await select()
  if (!row) {
    const sealed = await cipher.seal(INDEX_KEY_TIER, context, randomBytes(32).toString('base64'))
    await pool.query(
      'INSERT INTO security_keys (name, tier, sealed) VALUES ($1, $2, $3) ON CONFLICT (name) DO NOTHING',
      [INDEX_KEY, INDEX_KEY_TIER, sealed],
    )
    row = await select()
  }
  if (!row) throw new Error('the blind index key could not be stored')
  return Buffer.from(await cipher.open(INDEX_KEY_TIER, context, row.sealed), 'base64')
}

export class FieldVault {
  private constructor(
    private readonly cipher: FieldCipher,
    private readonly audit: ReadAudit,
    private readonly indexKey: Buffer,
  ) {}

  static async create(pool: Pool, keys: KeyProvider, options: FieldCipherOptions = {}): Promise<FieldVault> {
    const cipher = new FieldCipher(keys, options)
    return new FieldVault(cipher, new ReadAudit(pool), await loadIndexKey(pool, cipher))
  }

  sealBytes(ref: SealedRef, value: string): Promise<Buffer> {
    return this.cipher.seal(ref.tier, contextOf(ref), value)
  }

  async seal(ref: SealedRef, value: string): Promise<string> {
    return TEXT_PREFIX + (await this.sealBytes(ref, value)).toString('base64')
  }

  async sealNullable(ref: SealedRef, value: string | null): Promise<string | null> {
    return value === null ? null : this.seal(ref, value)
  }

  async read(reader: Reader, items: readonly SealedRead[], recent?: RecentReads): Promise<(string | null)[]> {
    const values = await Promise.all(
      items.map((item) => (item.sealed === null ? null : this.openOne(item, item.sealed))),
    )
    const entries = new Map<string, AuditEntry>()
    const fresh: string[] = []
    items.forEach((item, index) => {
      if (values[index] === null) return
      if (recent) {
        const unseen = recent.unseen(reader, item)
        if (unseen === null) return
        fresh.push(unseen)
      }
      const key = `${item.subject.kind}:${item.subject.id}:${item.field}`
      if (!entries.has(key)) {
        entries.set(key, { reader, subject: item.subject, field: item.field, tier: item.tier, allowed: true })
      }
    })
    await this.audit.record([...entries.values()])
    recent?.remember(fresh)
    return values
  }

  async readOne(reader: Reader, item: SealedRead): Promise<string | null> {
    const [value] = await this.read(reader, [item])
    return value ?? null
  }

  denied(reader: Reader, ref: SealedRef): Promise<void> {
    return this.audit.record([
      { reader, subject: ref.subject, field: ref.field, tier: ref.tier, allowed: false },
    ])
  }

  index(field: string, value: string): string {
    return createHmac('sha256', this.indexKey).update(`${field}\u0000${value}`).digest('base64url')
  }

  private openOne(ref: SealedRef, sealed: string | Buffer): Promise<string> {
    if (Buffer.isBuffer(sealed)) return this.cipher.open(ref.tier, contextOf(ref), sealed)
    if (!isSealedText(sealed)) throw new Error(`${ref.field} is not sealed`)
    return this.cipher.open(ref.tier, contextOf(ref), Buffer.from(sealed.slice(TEXT_PREFIX.length), 'base64'))
  }
}
