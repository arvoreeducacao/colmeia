import { Hono } from 'hono'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { AuthEnv } from '../auth/middleware.js'
import { PositionCatalog } from '../core/catalog.js'
import { PositionMerges } from '../core/position-merges.js'
import { positionLabel, positionWithSeniority, seniorityOf } from '../core/positions.js'
import { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { effectsOfMove, hasEffects } from './effects.js'
import { createPositionsModule } from './index.js'
import type { Catalog } from './model.js'

const people = {
  team: '00000000-0000-4000-8000-0000000000a1',
  ana: '00000000-0000-4000-8000-0000000000a2',
  left: '00000000-0000-4000-8000-0000000000a3',
}
const analyst = '00000000-0000-4000-8000-0000000000b1'
const senior = '00000000-0000-4000-8000-0000000000b2'

const person = (id: string, name: string, extra: Partial<Person> = {}): Person => ({
  id,
  name,
  preferredName: null,
  workEmail: `${name.toLowerCase()}@example.com`,
  positionId: null,
  teamId: null,
  leaderId: null,
  status: 'active',
  startDate: '2026-01-05',
  endDate: null,
  ...extra,
})

describe('the words of a position', () => {
  it('shows the seniority of the person first, then the old level of the position', () => {
    const position = { title: 'Analista de Dados', level: 'Analista Júnior' }
    expect(seniorityOf({ seniorityName: 'Pleno' }, position)).toBe('Pleno')
    expect(seniorityOf({ seniorityName: null }, position)).toBe('Analista Júnior')
    expect(seniorityOf({}, undefined)).toBeNull()
    expect(positionWithSeniority({ seniorityName: 'Pleno' }, position)).toBe('Analista de Dados Pleno')
    expect(positionLabel(position)).toBe('Analista de Dados (Analista Júnior)')
    expect(positionLabel({ title: 'Analista Junior', level: 'Júnior' })).toBe('Analista Junior')
  })

  it('compares the access and the tracks of two positions', () => {
    const crm = { systemId: 'crm', name: 'CRM', scope: null }
    const uses = {
      access: new Map([
        ['a', [crm, { systemId: 'drive', name: 'Drive', scope: 'Vendas' }]],
        ['b', [crm, { systemId: 'drive', name: 'Drive', scope: 'Dados' }]],
      ]),
      tracks: new Map([['a', [{ id: 'sales', title: 'Vendas' }]]]),
    }
    const effects = effectsOfMove(uses, 'a', 'b')
    expect(effects.access.added.map((item) => item.scope)).toEqual(['Dados'])
    expect(effects.access.removed.map((item) => item.scope)).toEqual(['Vendas'])
    expect(effects.tracks.removed).toEqual([{ id: 'sales', title: 'Vendas' }])
    expect(hasEffects(effectsOfMove(uses, 'a', 'a'))).toBe(false)
    expect(hasEffects(effectsOfMove(uses, null, 'c'))).toBe(false)
  })
})

describe.skipIf(!testDatabaseUrl)('positions and seniorities', () => {
  let db: { pool: Pool; close: () => Promise<void> }
  let core: CoreStore
  const updated: string[] = []
  const access = new Map([[senior, [{ systemId: 'crm', name: 'CRM', scope: null }]]])

  const as = (roles: Viewer['roles']) => {
    const app = new Hono<AuthEnv>()
    app.use('*', async (c, next) => {
      c.set('viewer', { personId: people.team, roles })
      await next()
    })
    const { routes } = createPositionsModule({
      core,
      catalog: new PositionCatalog(db.pool),
      access: { positionItems: async () => access, ownItems: async () => new Map() },
      learning: { positionTracks: async () => new Map() },
      merges: new PositionMerges(db.pool),
      openRequests: async () => 0,
      writePackage: async () => {},
      writeOwnPackages: async () => {},
      writeTrackPositions: async () => {},
    })
    app.route('/', routes)
    return async (method: string, path: string, body?: unknown) => {
      const response = await app.request(path, {
        method,
        ...(body === undefined
          ? {}
          : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
      })
      return { status: response.status, body: await response.json() }
    }
  }
  const team = (method: string, path: string, body?: unknown) =>
    as(['employee', 'people_team'])(method, path, body)
  const list = async () => (await team('GET', '/')).body as Catalog

  beforeAll(async () => {
    db = await openTestDatabase()
    core = new CoreStore(db.pool)
    await core.upsertPosition({
      id: analyst,
      title: 'Analista de Dados',
      level: 'Júnior',
      track: 'individual',
    })
    await core.upsertPosition({ id: senior, title: 'Coordenação', level: null, track: 'leadership' })
    await core.upsertPerson(person(people.team, 'Lia'))
    await core.upsertPerson(person(people.ana, 'Ana', { positionId: analyst }))
    await core.upsertPerson(person(people.left, 'Leo', { positionId: analyst, status: 'offboarded' }))
    core.events.on('person.updated', (changed) => updated.push(changed.id))
  })

  afterAll(async () => {
    await db?.close()
  })

  it('starts with the three seniorities and counts only who works here', async () => {
    const { positions, seniorities } = await list()
    expect(seniorities.map((item) => item.name)).toEqual(['Júnior', 'Pleno', 'Sênior'])
    expect(positions.find((item) => item.id === analyst)).toEqual({
      id: analyst,
      title: 'Analista de Dados',
      level: 'Júnior',
      people: 1,
      systems: 0,
      tracks: 0,
      archived: false,
    })
    expect(positions.find((item) => item.id === senior)).toMatchObject({ people: 0, systems: 1 })
  })

  it('creates, renames, archives and brings back a position, and refuses a repeated name', async () => {
    const created = await team('POST', '/', { title: '  Designer ' })
    expect(created.status).toBe(201)
    const { id } = created.body
    expect(await team('POST', '/', { title: 'DESIGNER' })).toMatchObject({
      status: 409,
      body: { error: 'duplicate_name', existing: { id, name: 'Designer', archived: false } },
    })
    expect((await team('PUT', `/${id}`, { title: 'analista de dados' })).status).toBe(409)
    expect((await team('PUT', `/${id}`, { title: 'Designer de Produto' })).status).toBe(200)
    expect((await core.listPositions()).find((item) => item.id === id)).toMatchObject({
      title: 'Designer de Produto',
      formerNames: [{ title: 'Designer', level: null }],
    })
    expect((await team('PUT', `/${id}/archived`, { archived: true })).status).toBe(200)
    expect((await team('GET', '/options')).body.positions).toContainEqual({
      id,
      title: 'Designer de Produto',
      archived: true,
    })
    expect((await team('PUT', `/people/${people.ana}`, { positionId: id, seniorityId: null })).status).toBe(
      422,
    )
    await team('PUT', `/${id}/archived`, { archived: false })
    expect((await list()).positions.find((item) => item.id === id)?.archived).toBe(false)
  })

  it('archives a position without touching who holds it', async () => {
    const before = updated.length
    await team('PUT', `/${analyst}/archived`, { archived: true })
    expect((await core.getPerson(people.ana))?.positionId).toBe(analyst)
    expect(updated).toHaveLength(before)
    await team('PUT', `/${analyst}/archived`, { archived: false })
  })

  it('creates, orders and renames seniorities', async () => {
    const { id } = (await team('POST', '/seniorities', { name: 'Especialista' })).body
    expect((await team('POST', '/seniorities', { name: 'senior' })).status).toBe(409)
    const ids = (await list()).seniorities.map((item) => item.id)
    expect((await team('PUT', '/seniorities/order', { ids: ids.slice(1) })).status).toBe(409)
    expect((await team('PUT', '/seniorities/order', { ids: [id, ...ids.slice(0, -1)] })).status).toBe(200)
    await team('PUT', `/seniorities/${id}`, { name: 'Especialista técnico' })
    expect((await list()).seniorities.map((item) => item.name)).toEqual([
      'Especialista técnico',
      'Júnior',
      'Pleno',
      'Sênior',
    ])
    await team('PUT', `/seniorities/${id}/archived`, { archived: true })
    expect((await team('PUT', '/seniorities/order', { ids: ids.slice(0, 3).reverse() })).status).toBe(200)
  })

  it('corrects the seniority of a person and no other writer wipes it', async () => {
    const pleno = (await core.listSeniorities()).find((item) => item.name === 'Pleno')?.id as string
    const events = await db.pool.query('SELECT count(*)::int AS total FROM timeline_events')
    const corrected = await team('PUT', `/people/${people.ana}`, { positionId: analyst, seniorityId: pleno })
    expect(corrected.status).toBe(200)
    expect((await team('GET', `/people/${people.ana}`)).body).toEqual({
      positionId: analyst,
      seniorityId: pleno,
    })
    await core.upsertPerson(
      person(people.ana, 'Ana Lima', { positionId: analyst, workEmail: 'ana@example.com' }),
    )
    expect(await core.getPerson(people.ana)).toMatchObject({
      name: 'Ana Lima',
      seniorityId: pleno,
      seniorityName: 'Pleno',
    })
    expect((await db.pool.query('SELECT count(*)::int AS total FROM timeline_events')).rows).toEqual(
      events.rows,
    )
    const { rows } = await db.pool.query(
      'SELECT to_seniority_id, corrected_by FROM person_position_corrections WHERE person_id = $1',
      [people.ana],
    )
    expect(rows).toEqual([{ to_seniority_id: pleno, corrected_by: people.team }])
  })

  it('shows what changes in access before a correction, and waits for that exact answer', async () => {
    const move = { positionId: senior, seniorityId: null }
    const asked = await team('PUT', `/people/${people.ana}`, move)
    expect(asked).toMatchObject({
      status: 409,
      body: { error: 'needs_review', effects: { access: { added: [{ name: 'CRM' }], removed: [] } } },
    })
    expect((await team('PUT', `/people/${people.ana}`, { ...move, accepted: 'other' })).status).toBe(409)
    expect((await core.getPerson(people.ana))?.positionId).toBe(analyst)
    expect((await team('PUT', `/people/${people.ana}`, { ...move, accepted: asked.body.key })).status).toBe(
      200,
    )
    expect(await core.getPerson(people.ana)).toMatchObject({ positionId: senior, seniorityId: null })
  })

  it('answers only the people team', async () => {
    const employee = as(['employee'])
    for (const [method, path, body] of [
      ['GET', '/', undefined],
      ['GET', '/options', undefined],
      ['POST', '/', { title: 'Outro' }],
      ['PUT', `/people/${people.ana}`, { positionId: null, seniorityId: null }],
    ] as const)
      expect((await employee(method, path, body)).status).toBe(403)
    expect((await as(['employee', 'admin'])('GET', '/')).status).toBe(200)
    expect((await team('PUT', '/not-an-id', { title: 'Outro' })).status).toBe(404)
    expect((await team('GET', '/people/not-an-id')).status).toBe(404)
  })
})
