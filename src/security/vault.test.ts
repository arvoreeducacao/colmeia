import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { ReadAudit } from './audit.js'
import { createTestVault, testKeys } from './testing.js'
import type { FieldVault } from './vault.js'

const candidateId = '00000000-0000-4000-8000-0000000000c1'
const viewerId = '00000000-0000-4000-8000-0000000000a1'
const subject = { kind: 'candidate' as const, id: candidateId }

describe.skipIf(!testDatabaseUrl)('field vault on PostgreSQL', () => {
  let pool: Pool
  let vault: FieldVault
  let close: () => Promise<void>

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    vault = await createTestVault(pool)
  })

  afterAll(async () => {
    await close()
  })

  it('keeps one blind index key, sealed, for every instance of the service', async () => {
    const again = await createTestVault(pool, testKeys())
    expect(again.index('email', 'bia@example.com')).toBe(vault.index('email', 'bia@example.com'))
    expect(vault.index('email', 'bia@example.com')).not.toBe(vault.index('email', 'leo@example.com'))
    const { rows } = await pool.query<{ sealed: Buffer }>('SELECT sealed FROM security_keys')
    expect(rows).toHaveLength(1)
  })

  it('writes one audit row per subject and field it decrypts, and none for empty values', async () => {
    const reader = { personId: viewerId, purpose: 'application_record' }
    const ref = { subject, field: 'message', tier: 'personal' as const }
    const first = await vault.seal({ ...ref, scope: 'm1' }, 'Posso começar em janeiro.')
    const second = await vault.seal({ ...ref, scope: 'm2' }, 'Meu salário hoje é R$ 3.000.')
    expect(first.startsWith('enx1.')).toBe(true)
    const values = await vault.read(reader, [
      { ...ref, scope: 'm1', sealed: first },
      { ...ref, scope: 'm2', sealed: second },
      { subject, field: 'phone', tier: 'personal', sealed: null },
    ])
    expect(values).toEqual(['Posso começar em janeiro.', 'Meu salário hoje é R$ 3.000.', null])
    const rows = await new ReadAudit(pool).listForSubject(subject)
    expect(rows).toEqual([
      expect.objectContaining({
        viewerId,
        agent: null,
        subjectKind: 'candidate',
        field: 'message',
        tier: 'personal',
        purpose: 'application_record',
        allowed: true,
      }),
    ])
  })

  it('records agent reads by the agent and refuses values that are not sealed', async () => {
    const ref = { subject, field: 'resume', tier: 'personal' as const }
    const sealed = await vault.seal(ref, 'Atendimento por dois anos.')
    await vault.readOne({ agent: 'recruiting', purpose: 'screening' }, { ...ref, sealed })
    const [latest] = await new ReadAudit(pool).listForSubject(subject)
    expect(latest).toMatchObject({
      viewerId: null,
      agent: 'recruiting',
      field: 'resume',
      purpose: 'screening',
    })
    await expect(
      vault.readOne({ agent: 'recruiting', purpose: 'screening' }, { ...ref, sealed: 'texto puro' }),
    ).rejects.toThrow(/not sealed/)
  })

  it('records a denied read', async () => {
    await vault.denied(
      { personId: viewerId, purpose: 'person_page' },
      { subject, field: 'email', tier: 'personal' },
    )
    const [latest] = await new ReadAudit(pool).listForSubject(subject)
    expect(latest).toMatchObject({ field: 'email', allowed: false })
  })
})
