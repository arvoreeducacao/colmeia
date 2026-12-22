import { randomUUID } from 'node:crypto'
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { admissionStarters } from '../admission/starters.js'
import { type FlowDefinition, flowDefinitionSchema } from '../flows/model.js'
import { migrate, migrationsDir } from './migrate.js'
import { createPool, type Pool } from './pool.js'
import { testDatabaseUrl } from './test-database.js'

const migration = '0089_admission_emails.sql'

describe.skipIf(!testDatabaseUrl)('publishing the e-mails before joining', () => {
  let admin: Pool
  let pool: Pool
  let before: string
  const schema = `test_${randomUUID().replaceAll('-', '')}`

  const withoutEmails = (definition: FlowDefinition): FlowDefinition => {
    const steps = definition.steps.filter((step) => step.action !== 'draft_email' && step.day <= 4)
    const access = steps.find((step) => step.key === 'access')
    if (!access) throw new Error('no access step')
    const welcome = { ...access, key: 'welcome', name: 'Boas-vindas', day: -2, action: 'send_welcome' }
    return {
      ...definition,
      documents: [{ title: 'Texto da casa', body: 'Fica como está' }],
      steps: steps.flatMap((step) => (step.key === 'access' ? [welcome, step] : [step])),
    }
  }

  const add = async (name: string, definition: FlowDefinition, published = true) => {
    const id = randomUUID()
    await pool.query(`INSERT INTO flow_templates (id, kind, name) VALUES ($1, 'admission', $2)`, [id, name])
    await pool.query(
      'INSERT INTO flow_template_versions (template_id, version, definition, published_at) VALUES ($1, 5, $2, $3)',
      [id, JSON.stringify(definition), published ? new Date() : null],
    )
    return id
  }

  const versionsOf = async (id: string) =>
    (
      await pool.query<{ version: number; definition: unknown; published_at: Date | null }>(
        'SELECT version, definition, published_at FROM flow_template_versions WHERE template_id = $1 ORDER BY version',
        [id],
      )
    ).rows

  beforeAll(async () => {
    before = mkdtempSync(join(tmpdir(), 'migrations-'))
    admin = createPool(testDatabaseUrl as string)
    await admin.query(`CREATE SCHEMA ${schema}`)
    pool = createPool(testDatabaseUrl as string, { searchPath: schema })
    for (const file of readdirSync(migrationsDir).filter((name) => name.endsWith('.sql') && name < migration))
      copyFileSync(join(migrationsDir, file), join(before, file))
    await migrate(pool, before)
    copyFileSync(join(migrationsDir, migration), join(before, migration))
  }, 60_000)

  afterAll(async () => {
    await pool.end()
    await admin.query(`DROP SCHEMA ${schema} CASCADE`)
    await admin.end()
    rmSync(before, { recursive: true })
  })

  it('publishes a new version with the e-mails and leaves the old one as it was', async () => {
    const [clt, pj] = admissionStarters.map((starter) => withoutEmails(starter.definition))
    if (!clt || !pj) throw new Error('no starters')
    const cltId = await add('CLT', clt)
    const pjId = await add('PJ', pj)
    const draftId = await add('Draft', clt, false)
    const readyId = await add('Ready', admissionStarters[0]?.definition as FlowDefinition)
    expect(await migrate(pool, before)).toEqual([migration])

    const [old, added] = await versionsOf(cltId)
    expect(old?.definition).toEqual(clt)
    expect(added).toMatchObject({ version: 6, published_at: expect.any(Date) })
    const definition = flowDefinitionSchema.parse(added?.definition)
    expect(definition.steps.map((step) => step.key)).toEqual([
      'record',
      'proposal_email',
      'documents',
      'contract',
      'accounts',
      'equipment',
      'equipment_email',
      'first_week',
      'medical_exam',
      'medical_exam_email',
      'bank_account_email',
      ...clt.steps
        .map((step) => step.key)
        .filter(
          (_key, index, keys) => index > keys.indexOf('medical_exam') && index < keys.indexOf('welcome'),
        ),
      'access',
      'first_day_email',
      'work_email_email',
      ...clt.steps.map((step) => step.key).filter((_, index, keys) => index > keys.indexOf('access')),
    ])
    const starter = admissionStarters[0]?.definition
    for (const step of definition.steps.filter((item) => item.action === 'draft_email')) {
      expect(step).toEqual(starter?.steps.find((item) => item.key === step.key))
      expect(step.approval).not.toBeNull()
      expect(
        definition.documents.some(
          (text) => text.title === step.name || text.title.startsWith(`${step.name} (`),
        ),
      ).toBe(true)
    }
    expect(definition.documents[0]).toEqual({ title: 'Texto da casa', body: 'Fica como está' })

    const pjKeys = flowDefinitionSchema.parse((await versionsOf(pjId))[1]?.definition).steps.map((s) => s.key)
    expect(pjKeys).toContain('first_day_email')
    expect(pjKeys).not.toContain('medical_exam_email')
    expect(pjKeys).not.toContain('bank_account_email')
    expect(await versionsOf(draftId)).toHaveLength(1)
    expect(await versionsOf(readyId)).toHaveLength(1)
  })
})
