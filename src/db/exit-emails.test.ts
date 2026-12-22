import { randomUUID } from 'node:crypto'
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type FlowDefinition, flowDefinitionSchema } from '../flows/model.js'
import { contractorStarter, offboardingStarter } from '../offboarding/starters.js'
import { migrate, migrationsDir } from './migrate.js'
import { createPool, type Pool } from './pool.js'
import { testDatabaseUrl } from './test-database.js'

const migration = '0105_exit_emails.sql'

describe.skipIf(!testDatabaseUrl)('publishing the e-mails of the exit', () => {
  let admin: Pool
  let pool: Pool
  let before: string
  const schema = `test_${randomUUID().replaceAll('-', '')}`
  const house = { title: 'Texto da casa', body: 'Fica como está' }
  const old: FlowDefinition = {
    ...offboardingStarter,
    documents: [house],
    steps: offboardingStarter.steps.filter((step) => step.action !== 'draft_email'),
  }

  const add = async (definition: FlowDefinition, published = true) => {
    const id = randomUUID()
    await pool.query(`INSERT INTO flow_templates (id, kind, name) VALUES ($1, 'offboarding', $2)`, [
      id,
      `Desligamento ${id}`,
    ])
    await pool.query(
      'INSERT INTO flow_template_versions (template_id, version, definition, published_at) VALUES ($1, 4, $2, $3)',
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

  it('publishes a new version with the two e-mails and keeps the old one', async () => {
    const id = await add(old)
    const draftId = await add(old, false)
    const readyId = await add(offboardingStarter)
    const otherId = await add({ ...old, steps: old.steps.filter((step) => step.key !== 'conversation') })
    expect(await migrate(pool, before)).toEqual([migration])

    const [first, added] = await versionsOf(id)
    expect(first?.definition).toEqual(old)
    expect(added).toMatchObject({ version: 5, published_at: expect.any(Date) })
    const definition = flowDefinitionSchema.parse(added?.definition)
    expect(definition.steps).toEqual(offboardingStarter.steps)
    expect(definition.documents).toEqual([house, ...offboardingStarter.documents])
    const contractors = await pool.query<{ version: number; definition: unknown }>(
      `SELECT v.version, v.definition FROM flow_template_versions v
       JOIN flow_templates t ON t.id = v.template_id WHERE t.name = 'Desligamento PJ'`,
    )
    expect(contractors.rows).toHaveLength(1)
    const contractor = flowDefinitionSchema.parse(contractors.rows[0]?.definition)
    expect(contractor).toEqual({
      ...contractorStarter,
      documents: [house, ...contractorStarter.documents],
    })
    for (const other of [draftId, readyId, otherId]) expect(await versionsOf(other)).toHaveLength(1)
  })
})
