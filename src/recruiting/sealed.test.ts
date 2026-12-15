import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { ReadAudit } from '../security/audit.js'
import { candidate, createHarness, type Harness } from './test-harness.js'

describe.skipIf(!testDatabaseUrl)('candidate data sealed at rest', () => {
  let h: Harness
  let applicationId: string
  let candidateId: string

  beforeAll(async () => {
    h = await createHarness()
    const opening = await h.openOpening()
    await h.apply(
      opening.slug,
      candidate('Camila Souza', 'Camila@Example.com', { phone: '+55 21 98765-4321' }),
    )
    applicationId = await h.applicationIdOf('camila@example.com')
    candidateId = (
      await h.pool.query<{ candidate_id: string }>(
        'SELECT candidate_id FROM recruiting_applications WHERE id = $1',
        [applicationId],
      )
    ).rows[0]?.candidate_id as string
    await h.recruiting.screening.screenPending()
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('keeps contact, resume, answer and messages out of the database in plain text', async () => {
    const { rows } = await h.pool.query<Record<string, string | null>>(
      `SELECT c.email, c.phone, c.email_index, a.resume_text, a.assessment_answer
       FROM recruiting_candidates c JOIN recruiting_applications a ON a.candidate_id = c.id WHERE a.id = $1`,
      [applicationId],
    )
    const row = rows[0] as Record<string, string | null>
    for (const column of ['email', 'phone', 'resume_text', 'assessment_answer']) {
      expect(row[column]?.startsWith('enx1.')).toBe(true)
    }
    expect(JSON.stringify(row)).not.toMatch(/camila@|98765|WhatsApp|terça/i)
    const messages = await h.pool.query<{ body: string }>(
      'SELECT body FROM recruiting_messages WHERE application_id = $1',
      [applicationId],
    )
    expect(messages.rows.length).toBeGreaterThan(0)
    expect(messages.rows.every((message) => message.body.startsWith('enx1.'))).toBe(true)
    const actions = await h.pool.query<{ output: unknown }>(
      `SELECT output FROM agent_actions WHERE action = 'conversation' AND subject_ref = $1`,
      [`application:${applicationId}`],
    )
    expect(actions.rows.length).toBeGreaterThan(0)
    expect(actions.rows.every((row) => !('reply' in (row.output as object)))).toBe(true)
  })

  it('records what the agents decrypted to screen and to message the candidate', async () => {
    const rows = await new ReadAudit(h.pool).listForSubject({ kind: 'candidate', id: candidateId })
    const agentReads = rows
      .filter((row) => row.agent === 'recruiting')
      .map((row) => `${row.purpose}:${row.field}`)
    expect(agentReads).toEqual(
      expect.arrayContaining(['screening:resume', 'screening:assessment_answer', 'message_candidate:phone']),
    )
    expect(rows.every((row) => row.viewerId === null)).toBe(true)
  })

  it('shows the record to the people team and records each field they read', async () => {
    const record = await h.call(people.peopleTeam, 'GET', `/applications/${applicationId}/record`)
    expect(record.status).toBe(200)
    expect(record.body.candidate).toMatchObject({ email: 'camila@example.com', phone: '+55 21 98765-4321' })
    expect(record.body.application.resumeText).toBe('Atendimento por WhatsApp numa loja por dois anos.')
    const rows = await new ReadAudit(h.pool).listForSubject({ kind: 'candidate', id: candidateId })
    const viewerReads = rows
      .filter((row) => row.viewerId === people.peopleTeam)
      .map((row) => `${row.purpose}:${row.field}`)
      .sort()
    expect(viewerReads).toEqual([
      'application_record:assessment_answer',
      'application_record:email',
      'application_record:message',
      'application_record:phone',
      'application_record:resume',
    ])
  })

  it('finds the same candidate again by e-mail without reading it in plain text', async () => {
    const again = await h.recruiting.store.upsertCandidate({
      name: 'Camila S.',
      email: ' CAMILA@example.com',
      phone: null,
      city: 'Niterói',
    })
    expect(again).toEqual({ id: candidateId, name: 'Camila S.', city: 'Niterói', hasPhone: true })
  })
})
