import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createFakeGateway } from '../agents/fake-gateway.js'
import { SessionStore } from '../auth/sessions.js'
import type { Config } from '../config.js'
import { people } from '../core/fixtures.js'
import { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { ReadAudit } from '../security/audit.js'
import { createTestVault } from '../security/testing.js'
import { createApp } from '../server/app.js'
import { createConversationsModule } from './index.js'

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

const person = (id: string, name: string, leaderId: string | null): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: null,
  teamId: null,
  leaderId,
  status: 'active',
  startDate: '2026-01-05',
  endDate: null,
})

const secondPeopleTeam = people.recipient

describe.skipIf(!testDatabaseUrl)('notes from the people team', () => {
  let pool: Pool
  let close: () => Promise<void>
  let app: ReturnType<typeof createApp>
  const clock = new Date('2027-03-10T12:00:00Z')
  const cookies = new Map<string, string>()

  const call = async (as: string, method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { cookie: cookies.get(as) ?? '', 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    return { status: response.status, body: await response.json() }
  }

  beforeAll(async () => {
    const db = await openTestDatabase()
    pool = db.pool
    close = db.close
    const core = new CoreStore(pool, await createTestVault(pool))
    const sessions = new SessionStore(pool, () => clock.getTime())
    await core.upsertPerson(person(people.ceo, 'Ana', null))
    await core.upsertPerson(person(people.director, 'Diana', people.ceo))
    await core.upsertPerson(person(people.manager, 'Marcos', people.director))
    await core.upsertPerson(person(people.analyst, 'Bruna', people.manager))
    await core.upsertPerson(person(people.peer, 'Caio', people.manager))
    await core.upsertPerson(person(people.peopleTeam, 'Lia', people.ceo))
    await core.upsertPerson(person(secondPeopleTeam, 'Rita', people.ceo))
    await core.upsertPerson(person(people.admin, 'Otto', people.ceo))
    await sessions.grantRole(people.peopleTeam, 'people_team')
    await sessions.grantRole(secondPeopleTeam, 'people_team')
    await sessions.grantRole(people.admin, 'admin')
    for (const id of [
      people.director,
      people.manager,
      people.analyst,
      people.peer,
      people.peopleTeam,
      secondPeopleTeam,
      people.admin,
    ]) {
      cookies.set(id, `colmeia_session=${(await sessions.create(id)).token}`)
    }
    const conversations = createConversationsModule({
      pool,
      core,
      vault: await createTestVault(pool),
      gateway: createFakeGateway(),
      now: () => clock,
      timeZone: 'America/Sao_Paulo',
    })
    app = createApp({ config, core, sessions, conversations })
  })

  afterAll(async () => {
    await close()
  })

  const note = {
    personId: people.analyst,
    heldWith: people.manager,
    heldOn: '2027-03-09',
    kind: 'conversation',
    text: 'Conversaram ao vivo sobre a meta do trimestre e a vontade dela de ir para vendas.',
  }

  it('lets only the people team write a note, never a leader', async () => {
    expect((await call(people.manager, 'POST', '/api/conversations/notes', note)).status).toBe(403)
    expect((await call(people.admin, 'POST', '/api/conversations/notes', note)).status).toBe(403)
    expect(
      (await call(people.peopleTeam, 'POST', '/api/conversations/notes', { ...note, heldOn: '2027-03-11' }))
        .status,
    ).toBe(400)
    expect(
      (
        await call(people.peopleTeam, 'POST', '/api/conversations/notes', {
          ...note,
          heldWith: people.analyst,
        })
      ).status,
    ).toBe(400)
    expect(
      (
        await call(people.peopleTeam, 'POST', '/api/conversations/notes', {
          ...note,
          personId: '00000000-0000-4000-8000-0000000000ff',
        })
      ).status,
    ).toBe(404)
    const written = await call(people.peopleTeam, 'POST', '/api/conversations/notes', note)
    expect(written).toMatchObject({
      status: 201,
      body: {
        person: { name: 'Bruna' },
        heldWith: { name: 'Marcos' },
        heldOn: '2027-03-09',
        kind: 'conversation',
        text: note.text,
        writtenBy: { name: 'Lia' },
        canEdit: true,
      },
    })
    const { rows } = await pool.query<{ content: string }>('SELECT content FROM conversation_notes')
    expect(rows[0]?.content.startsWith('enx1.')).toBe(true)
    expect(rows[0]?.content).not.toContain('meta')
  })

  it('is read by the person, the leaders above and the people team, like any development signal', async () => {
    for (const reader of [people.analyst, people.manager, people.director, secondPeopleTeam]) {
      const listed = await call(reader, 'GET', `/api/conversations/notes?personId=${people.analyst}`)
      expect(listed.status).toBe(200)
      expect(listed.body.notes.map((item: { text: string }) => item.text)).toEqual([note.text])
    }
    const other = await call(secondPeopleTeam, 'GET', `/api/conversations/notes?personId=${people.analyst}`)
    expect(other.body.notes[0].canEdit).toBe(false)
    expect(
      (await call(people.peer, 'GET', `/api/conversations/notes?personId=${people.analyst}`)).status,
    ).toBe(403)
    expect(
      (await call(people.admin, 'GET', `/api/conversations/notes?personId=${people.analyst}`)).status,
    ).toBe(403)
    const audit = await new ReadAudit(pool).listForSubject({ kind: 'person', id: people.analyst })
    expect(audit).toContainEqual(
      expect.objectContaining({ viewerId: people.peer, field: 'conversation_note', allowed: false }),
    )
    expect(audit).toContainEqual(
      expect.objectContaining({
        viewerId: people.manager,
        field: 'conversation_note',
        purpose: 'person_notes',
      }),
    )
  })

  it('counts a note of a conversation with the leader as contact', async () => {
    const overview = await call(people.peopleTeam, 'GET', '/api/conversations/leaders')
    const marcos = overview.body.leaders.find(
      (row: { leader: { id: string } }) => row.leader.id === people.manager,
    )
    expect(marcos.talkedWith).toBe(1)
    expect(marcos.contacts[0]).toMatchObject({ person: { name: 'Bruna' }, channel: 'note', inPeriod: true })
    expect(marcos.contacts[1]).toMatchObject({ person: { name: 'Caio' }, lastAt: null, late: false })
  })

  it('lets only who wrote the note change or remove it', async () => {
    const [current] = (
      await call(people.peopleTeam, 'GET', `/api/conversations/notes?personId=${people.analyst}`)
    ).body.notes
    const change = {
      heldWith: null,
      heldOn: '2027-03-08',
      kind: 'feedback',
      text: 'Gente deu um retorno sobre a apresentação.',
    }
    expect(
      (await call(secondPeopleTeam, 'PUT', `/api/conversations/notes/${current.id}`, change)).status,
    ).toBe(403)
    const changed = await call(people.peopleTeam, 'PUT', `/api/conversations/notes/${current.id}`, change)
    expect(changed.body).toMatchObject({ heldWith: null, kind: 'feedback', text: change.text })
    expect((await call(secondPeopleTeam, 'DELETE', `/api/conversations/notes/${current.id}`)).status).toBe(
      403,
    )
    expect((await call(people.peopleTeam, 'DELETE', `/api/conversations/notes/${current.id}`)).status).toBe(
      200,
    )
    const listed = await call(people.analyst, 'GET', `/api/conversations/notes?personId=${people.analyst}`)
    expect(listed.body.notes).toEqual([])
  })
})
