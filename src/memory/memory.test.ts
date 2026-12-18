import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFakeGateway } from '../agents/fake-gateway.js'
import { tierOf } from '../agents/gateway.js'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from '../server/app.js'
import { refusedByTerms } from './guard.js'
import { createMemoryModule, type MemoryModule } from './index.js'
import { momentOf } from './model.js'

const config: Config = {
  port: 3000,
  baseUrl: 'https://people.example.com',
  sessionSecret: 'a'.repeat(32),
  google: {
    clientId: 'client-id',
    clientSecret: 'client-secret',
    allowedDomains: ['example.com'],
    callbackPath: '/auth/google/callback',
  },
  roleGrants: {},
}

const newcomer = '00000000-0000-4000-8000-000000000301'
const colleague = '00000000-0000-4000-8000-000000000302'

const person = (id: string, name: string, leaderId: string | null, startDate: string): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: null,
  teamId: null,
  leaderId,
  status: 'active',
  startDate,
  endDate: null,
})

describe('memory of a person', () => {
  it('reads the moment from the record', () => {
    const start = { status: 'active' as const, startDate: '2027-03-01' }
    expect(momentOf(start, [], '2027-02-20')).toEqual([{ kind: 'arriving', on: '2027-03-01' }])
    expect(momentOf(start, [], '2027-03-10')).toEqual([
      { kind: 'first_month', since: '2027-03-01' },
      { kind: 'probation', until: '2027-05-29' },
    ])
    const changed = [
      { type: 'team_changed' as const, occurredAt: '2027-07-01T12:00:00.000Z', tier: 'general' as const },
      {
        type: 'feedback_given' as const,
        occurredAt: '2027-07-02T12:00:00.000Z',
        tier: 'development' as const,
      },
    ]
    expect(momentOf(start, changed, '2027-07-20')).toEqual([
      { kind: 'tenure', since: '2027-03-01' },
      { kind: 'team_changed', on: '2027-07-01' },
    ])
    expect(momentOf(start, changed, '2027-10-20')).toEqual([{ kind: 'tenure', since: '2027-03-01' }])
    expect(momentOf({ status: 'offboarded', startDate: '2027-03-01' }, [], '2027-03-10')).toEqual([])
  })

  it('refuses health, pay and listening by the words before any model call', () => {
    expect(refusedByTerms('Está afastada por uma cirurgia no joelho')).toBe('health')
    expect(refusedByTerms('Pediu aumento de salário')).toBe('pay')
    expect(refusedByTerms('Fez uma denúncia no canal de escuta')).toBe('listening')
    expect(refusedByTerms('Prefere ser chamada de Ju')).toBeNull()
  })
})

describe.skipIf(!testDatabaseUrl)('memory of a person over the API and Slack', () => {
  let pool: Pool
  let close: () => Promise<void>
  let sessions: SessionStore
  let app: ReturnType<typeof createApp>
  let memory: MemoryModule
  let clock = new Date('2027-03-10T12:00:00Z')
  const gateway = createFakeGateway()
  let check: (prompt: string) => string = () => 'none'

  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: {
        cookie: `colmeia_session=${(await sessions.create(as)).token}`,
        'content-type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, body: await response.json() }
  }
  const checks = () => gateway.calls.filter((entry) => entry.feature === 'memory.check_note')

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const vault = await createTestVault(pool)
    const core = new CoreStore(pool, vault)
    sessions = new SessionStore(pool, () => clock.getTime())
    await core.upsertPerson(person(people.ceo, 'Ana', null, '2020-01-06'))
    await core.upsertPerson(person(people.peopleTeam, 'Lia', people.ceo, '2021-01-04'))
    await core.upsertPerson(person(people.admin, 'Otto', people.ceo, '2021-01-04'))
    await core.upsertPerson(person(people.manager, 'Marcos', people.ceo, '2022-01-03'))
    await core.upsertPerson(person(newcomer, 'Juliana', people.manager, '2027-03-01'))
    await core.upsertPerson(person(colleague, 'Caio', people.manager, '2024-05-06'))
    await sessions.grantRole(people.peopleTeam, 'people_team')
    await sessions.grantRole(people.admin, 'admin')
    memory = createMemoryModule({
      pool,
      core,
      vault,
      gateway,
      baseUrl: config.baseUrl,
      now: () => clock,
      timeZone: 'America/Sao_Paulo',
    })
    app = createApp({ config, core, sessions, memory })
    gateway.answer('memory.check_note', (entry) => ({ reason: check(String(entry.prompt)) }))
  })

  afterAll(async () => {
    await close()
  })

  it('lets the people team write a note, checked by the light model and sealed', async () => {
    const created = await call(people.peopleTeam, 'POST', `/api/memory/${newcomer}/notes`, {
      kind: 'preference',
      text: 'Gosta de mensagens curtas, sem áudio.',
    })
    expect(created.status).toBe(201)
    expect(created.body).toMatchObject({
      kind: 'preference',
      text: 'Gosta de mensagens curtas, sem áudio.',
      source: 'people_team',
      author: { id: people.peopleTeam, name: 'Lia' },
    })
    expect(tierOf(checks().at(-1) ?? { feature: '' })).toBe('light')
    const { rows } = await pool.query('SELECT content FROM memory_notes')
    expect(rows[0]?.content).toMatch(/^enx1\./)
    const { rows: actions } = await pool.query(
      "SELECT input, output FROM agent_actions WHERE agent = 'memory'",
    )
    expect(JSON.stringify(actions)).not.toContain('curtas')
  })

  it('refuses what must never enter, by the words or by the model, and stores nothing', async () => {
    const before = checks().length
    const health = await call(people.peopleTeam, 'POST', `/api/memory/${newcomer}/notes`, {
      kind: 'moment',
      text: 'Está afastada por uma cirurgia no joelho até janeiro',
    })
    expect(health).toEqual({ status: 422, body: { error: 'memory_refused', reason: 'health' } })
    expect(checks().length).toBe(before)
    check = () => 'one_on_one'
    const meeting = await call(people.peopleTeam, 'POST', `/api/memory/${newcomer}/notes`, {
      kind: 'history',
      text: 'Contou à liderança que quer mudar de área',
    })
    expect(meeting).toEqual({ status: 422, body: { error: 'memory_refused', reason: 'one_on_one' } })
    check = () => 'none'
    const { rows } = await pool.query('SELECT count(*)::int AS count FROM memory_notes')
    expect(rows[0]?.count).toBe(1)
  })

  it('shows the memory only to the people team and to the person, with the moment from the record', async () => {
    const own = await call(newcomer, 'GET', `/api/memory/${newcomer}`)
    expect(own.status).toBe(200)
    expect(own.body).toMatchObject({
      person: { id: newcomer, name: 'Juliana' },
      self: true,
      moment: [
        { kind: 'first_month', since: '2027-03-01' },
        { kind: 'probation', until: '2027-05-29' },
      ],
      notes: [{ text: 'Gosta de mensagens curtas, sem áudio.', source: 'people_team', author: null }],
    })
    expect((await call(people.peopleTeam, 'GET', `/api/memory/${newcomer}`)).body.notes[0].author).toEqual({
      id: people.peopleTeam,
      name: 'Lia',
    })
    for (const outsider of [people.manager, people.admin, colleague])
      expect(await call(outsider, 'GET', `/api/memory/${newcomer}`)).toEqual({
        status: 403,
        body: { error: 'forbidden' },
      })
    expect(
      (await call(colleague, 'POST', `/api/memory/${newcomer}/notes`, { kind: 'profile', text: 'Oi' }))
        .status,
    ).toBe(403)
    const { rows } = await pool.query(
      "SELECT viewer_id, allowed FROM read_audit WHERE field = 'memory_note' AND viewer_id = $1",
      [people.manager],
    )
    expect(rows).toEqual([{ viewer_id: people.manager, allowed: false }])
  })

  it('lets the person write, remove and undo within a day, and then deletes what was removed', async () => {
    const mine = await call(newcomer, 'POST', `/api/memory/${newcomer}/notes`, {
      kind: 'profile',
      text: 'Trabalha de Recife, remoto.',
    })
    expect(mine.body).toMatchObject({ source: 'person', author: null })
    const noteId = mine.body.id
    const removed = await call(newcomer, 'DELETE', `/api/memory/${newcomer}/notes/${noteId}`)
    expect(removed).toEqual({ status: 200, body: { undoUntil: '2027-03-11T12:00:00.000Z' } })
    const seen = await call(people.peopleTeam, 'GET', `/api/memory/${newcomer}`)
    expect(seen.body.notes.map((note: { text: string }) => note.text)).toEqual([
      'Gosta de mensagens curtas, sem áudio.',
    ])
    expect(
      (await call(people.peopleTeam, 'POST', `/api/memory/${newcomer}/notes/${noteId}/restore`)).status,
    ).toBe(404)
    const restored = await call(newcomer, 'POST', `/api/memory/${newcomer}/notes/${noteId}/restore`)
    expect(restored.body).toMatchObject({ id: noteId, text: 'Trabalha de Recife, remoto.' })
    await call(newcomer, 'DELETE', `/api/memory/${newcomer}/notes/${noteId}`)
    clock = new Date('2027-03-11T12:00:01Z')
    expect((await call(newcomer, 'POST', `/api/memory/${newcomer}/notes/${noteId}/restore`)).status).toBe(404)
    await call(newcomer, 'GET', `/api/memory/${newcomer}`)
    const { rows } = await pool.query('SELECT id FROM memory_notes WHERE id = $1', [noteId])
    expect(rows).toEqual([])
  })

  it('saves a preference told in Slack, briefs the agents with preferences only and refuses health', async () => {
    gateway.answer('memory.read_preference', (entry) =>
      String(entry.prompt).includes('Ju')
        ? { note: 'Prefere ser chamada de Ju.', reason: 'none' }
        : { note: null, reason: 'none' },
    )
    const handler = memory.slackHandler()
    expect(handler.kind).toBe('preference')
    const viewer = { personId: newcomer, roles: ['employee' as const] }
    const saved = await handler.start(viewer, 'Pode me chamar de Ju, por favor')
    expect(saved).toMatchObject({ status: 'answered', forget: true })
    expect(saved.messages[0]?.text).toContain('Anotado: _Prefere ser chamada de Ju._')
    expect(saved.messages[0]?.text).toContain(`<${config.baseUrl}/me/memory|O que a Colmeia sabe>`)
    const empty = await handler.start(viewer, 'Bom dia!')
    expect(empty.messages[0]?.text).toContain('Não entendi o que você quer que eu lembre')
    const refused = await handler.start(viewer, 'Lembre que estou de atestado médico')
    expect(refused.messages[0]?.text).toContain('Isso eu não guardo')
    const view = await call(newcomer, 'GET', `/api/memory/${newcomer}`)
    expect(view.body.notes).toContainEqual(
      expect.objectContaining({ kind: 'preference', source: 'agent', text: 'Prefere ser chamada de Ju.' }),
    )
    const brief = await memory.brief(newcomer)
    expect(brief).toBe(
      'Preferences the person shared: Gosta de mensagens curtas, sem áudio. Prefere ser chamada de Ju.',
    )
    expect(await memory.brief(colleague)).toBeNull()
    const { rows } = await pool.query(
      "SELECT agent, purpose FROM read_audit WHERE field = 'memory_note' AND agent IS NOT NULL",
    )
    expect(rows).toContainEqual({ agent: 'memory', purpose: 'brief' })
  })
})
