import { Hono } from 'hono'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createPostgresAccessRepository, writePackageItems } from '../access/postgres.js'
import type { AuthEnv } from '../auth/middleware.js'
import { PositionCatalog } from '../core/catalog.js'
import { PositionMerges } from '../core/position-merges.js'
import { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import type { Pool } from '../db/pool.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { writeTrackPositions } from '../learning/postgres.js'
import { groupsToSeparate } from './cleanup.js'
import { createPositionsModule } from './index.js'
import { linesOf, packageOptions, trackOptions } from './merge.js'
import type { Catalog, CleanupGroup, MergeInput, MergePreview, MergeRecord, UndoPreview } from './model.js'
import { readSeniority, titleWithoutSeniority } from './seniority-words.js'

const id = (tail: string) => `00000000-0000-4000-8000-${tail.padStart(12, '0')}`
const lia = id('a1')
const ana = id('a2')
const bia = id('a3')
const leo = id('a4')
const support = id('b1')
const supportJr = id('b2')
const supportFull = id('b3')

const seniorities = [
  { id: id('c1'), name: 'Júnior', rank: 1, archived: false },
  { id: id('c2'), name: 'Pleno', rank: 2, archived: false },
  { id: id('c3'), name: 'Especialista', rank: 3, archived: false },
]

describe('the seniority inside a title', () => {
  const read = (title: string, level: string | null = null) => {
    const reading = readSeniority({ title, level }, seniorities)
    return [reading.seniority?.name ?? null, reading.marked, reading.unclear]
  }

  it('reads the word in the title or in the old level', () => {
    expect(read('Analista de Suporte Pleno')).toEqual(['Pleno', true, false])
    expect(read('Analista de Suporte Jr.')).toEqual(['Júnior', true, false])
    expect(read('Designer', 'Analista Júnior')).toEqual(['Júnior', true, false])
    expect(read('Pedagogia', 'Especialista')).toEqual(['Especialista', true, false])
    expect(read('Diplomata')).toEqual([null, false, false])
    expect(read('Desenvolvimento PL/SQL')).toEqual([null, false, false])
  })

  it('leaves to the person what it cannot tell', () => {
    expect(read('Analista Pleno', 'Analista Júnior')).toEqual([null, true, true])
    expect(read('Analista Sênior')).toEqual([null, true, true])
    expect(read('Coordenação', 'Liderança')).toEqual([null, false, true])
  })

  it('takes the word out of the title', () => {
    expect(titleWithoutSeniority('Analista de Suporte Pleno')).toBe('Analista de Suporte')
    expect(titleWithoutSeniority('Analista Pleno de Dados')).toBe('Analista de Dados')
    expect(titleWithoutSeniority('Consultoria (Jr.)')).toBe('Consultoria')
    expect(titleWithoutSeniority('Vendas - Sênior')).toBe('Vendas')
    expect(titleWithoutSeniority('Pleno')).toBe('Pleno')
  })
})

describe('the positions with a seniority to separate', () => {
  const position = (tail: string, title: string, level: string | null = null, extra = {}) => ({
    id: id(tail),
    title,
    level,
    track: 'individual' as const,
    ...extra,
  })
  const groups = (positions: ReturnType<typeof position>[], holders: Record<string, number> = {}) =>
    groupsToSeparate(positions, seniorities, (item) => holders[item] ?? 0)

  it('groups by the name without the seniority and keeps the one that already has it', () => {
    const found = groups(
      [
        position('1', 'Analista de Suporte Pleno'),
        position('2', 'analista de suporte'),
        position('3', 'Analista de Suporte (Jr)'),
        position('4', 'Diplomata'),
      ],
      { [id('1')]: 9 },
    )
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ positionId: id('2'), title: 'analista de suporte', unclear: false })
    expect(found[0]?.positionIds).toEqual([id('1'), id('2'), id('3')])
    expect([...(found[0]?.marked ?? [])]).toEqual([id('1'), id('3')])
  })

  it('keeps the one with more people when none has the plain name', () => {
    const [found] = groups([position('1', 'Design Pleno'), position('2', 'Design Jr')], { [id('2')]: 3 })
    expect(found).toMatchObject({ positionId: id('2'), title: 'Design' })
  })

  it('leaves out what is archived or already merged, and repeated names without a seniority', () => {
    expect(
      groups([
        position('1', 'Design Pleno', null, { archived: true }),
        position('2', 'Vendas Jr', null, { mergedInto: id('9') }),
        position('3', 'Dados'),
        position('4', 'dados'),
      ]),
    ).toEqual([])
  })

  it('asks when the title and the level disagree, or when nothing is left of the name', () => {
    expect(groups([position('1', 'Design Pleno', 'Analista Júnior')])[0]?.unclear).toBe(true)
    expect(groups([position('1', 'Pleno')])[0]?.unclear).toBe(true)
    expect(groups([position('1', 'Design Pleno'), position('2', 'Design', 'Liderança')])[0]?.unclear).toBe(
      true,
    )
  })
})

describe('the choices of a merge', () => {
  const crm = { systemId: 'crm', name: 'CRM', scope: null }
  const drive = { systemId: 'drive', name: 'Drive', scope: null }
  const members = [
    { positionId: support, people: 2 },
    { positionId: supportJr, people: 3 },
  ]

  it('says who gains and who loses with each access package', () => {
    const options = packageOptions(
      members,
      new Map([
        [support, [crm]],
        [supportJr, [drive]],
      ]),
    )
    expect(options.map((option) => option.from)).toEqual([support, supportJr, 'all'])
    expect(options[0]?.outcome).toEqual({
      gains: [{ people: 3, names: ['CRM'] }],
      losses: [{ people: 3, names: ['Drive'] }],
    })
    expect(options[2]?.outcome.losses).toEqual([])
  })

  it('asks nothing when the packages are the same', () => {
    expect(
      packageOptions(
        members,
        new Map([
          [support, [crm]],
          [supportJr, [crm]],
        ]),
      ),
    ).toEqual([])
    expect(packageOptions(members, new Map())).toEqual([])
    expect(packageOptions(members, new Map([[support, [crm]]])).map((option) => option.from)).toEqual([
      support,
      supportJr,
    ])
  })

  it('lists only the tracks that are not of all', () => {
    const track = { id: 't1', title: 'Vendas' }
    expect(trackOptions(members, new Map([[support, [track]]]))).toEqual([
      { id: 't1', title: 'Vendas', positionIds: [support], starts: 3, stops: 2 },
    ])
    expect(
      trackOptions(
        members,
        new Map([
          [support, [track]],
          [supportJr, [track]],
        ]),
      ),
    ).toEqual([])
    expect(linesOf([{ people: 0, names: ['CRM'] }])).toEqual([])
  })
})

describe.skipIf(!testDatabaseUrl)('merging positions', () => {
  let db: { pool: Pool; close: () => Promise<void> } | undefined
  let core: CoreStore
  let call: (
    method: string,
    path: string,
    body?: unknown,
    roles?: Viewer['roles'],
  ) => Promise<{ status: number; body: never }>
  let updated: string[] = []
  let byName: Record<string, string> = {}

  const pool = () => (db as { pool: Pool }).pool
  const person = (personId: string, name: string, extra: Partial<Person> = {}): Person => ({
    id: personId,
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

  async function packages() {
    const found = await createPostgresAccessRepository(pool()).listPackages()
    return new Map(found.map((item) => [item.positionId, item.items.map((entry) => entry.systemId).sort()]))
  }

  async function audience(trackId: string): Promise<string[]> {
    const { rows } = await pool().query<{ ids: string[] }>(
      "SELECT content->'audience'->'positionIds' AS ids FROM learning_tracks WHERE id = $1",
      [trackId],
    )
    return (rows[0]?.ids ?? []).sort()
  }

  const place = async (personId: string) => {
    const found = await core.getPerson(personId)
    return [found?.positionId, found?.seniorityName]
  }

  const preview = async (...ids: string[]) =>
    (await call('GET', `/merges/preview?${ids.map((item) => `id=${item}`).join('&')}`)).body as MergePreview

  async function mergeBody(extra: Partial<MergeInput> = {}): Promise<MergeInput> {
    return {
      key: (await preview(support, supportJr)).key,
      positionId: support,
      title: 'Analista de Suporte',
      members: [
        { positionId: support, seniorityId: null },
        { positionId: supportJr, seniorityId: byName.Júnior as string },
      ],
      packageFrom: 'all',
      tracks: [{ id: 'sales', keep: true }],
      ...extra,
    }
  }

  const merge = async (extra: Partial<MergeInput> = {}) => {
    const answer = await call('POST', '/merges', await mergeBody(extra))
    expect(answer.status).toBe(201)
    return (answer.body as { id: string }).id
  }
  const undoPreview = async (mergeId: string) =>
    (await call('GET', `/merges/${mergeId}/undo`)).body as UndoPreview

  beforeEach(async () => {
    await db?.close()
    db = await openTestDatabase()
    core = new CoreStore(db.pool)
    for (const [positionId, title, level] of [
      [support, 'Analista de Suporte', null],
      [supportJr, 'Analista de Suporte Jr', 'Analista'],
      [supportFull, 'Atendimento', 'Pleno'],
    ] as const)
      await core.upsertPosition({ id: positionId, title, level, track: 'individual' })
    await core.upsertPerson(person(lia, 'Lia', { positionId: support }))
    byName = Object.fromEntries((await core.listSeniorities()).map((item) => [item.name, item.id]))
    await core.upsertPerson(person(ana, 'Ana', { positionId: supportJr }))
    await core.upsertPerson(person(bia, 'Bia', { positionId: supportJr, seniorityId: byName.Pleno }))
    await core.upsertPerson(person(leo, 'Leo', { positionId: supportJr, status: 'offboarded' }))
    await db.pool.query("INSERT INTO access_systems (id, name) VALUES ('crm', 'CRM'), ('drive', 'Drive')")
    await writePackageItems(db.pool, { positionId: support, items: [{ systemId: 'crm', scope: null }] })
    await writePackageItems(db.pool, { positionId: supportJr, items: [{ systemId: 'drive', scope: null }] })
    await db.pool.query('INSERT INTO learning_tracks (id, content) VALUES ($1, $2)', [
      'sales',
      { title: 'Vendas', audience: { kind: 'positions', positionIds: [supportJr] } },
    ])
    updated = []
    core.events.on('person.updated', (changed) => updated.push(changed.id))
    const names = new Map([
      ['crm', 'CRM'],
      ['drive', 'Drive'],
    ])
    const { routes } = createPositionsModule({
      core,
      catalog: new PositionCatalog(db.pool),
      merges: new PositionMerges(db.pool),
      openRequests: async (ids) => (ids.includes(supportJr) ? 1 : 0),
      writePackage: writePackageItems,
      writeTrackPositions,
      access: {
        positionItems: async () =>
          new Map(
            (await createPostgresAccessRepository(pool()).listPackages()).map((item) => [
              item.positionId,
              item.items.map((entry) => ({ ...entry, name: names.get(entry.systemId) ?? '' })),
            ]),
          ),
      },
      learning: {
        positionTracks: async () =>
          new Map((await audience('sales')).map((item) => [item, [{ id: 'sales', title: 'Vendas' }]])),
      },
    })
    call = async (method, path, body, roles = ['employee', 'people_team']) => {
      const app = new Hono<AuthEnv>()
      app.use('*', async (c, next) => {
        c.set('viewer', { personId: lia, roles })
        await next()
      })
      app.route('/', routes)
      const response = await app.request(path, {
        method,
        ...(body === undefined
          ? {}
          : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
      })
      return { status: response.status, body: (await response.json()) as never }
    }
  })

  afterAll(async () => {
    await db?.close()
  })

  it('shows who moves, the access and the tracks that differ, and what is in progress', async () => {
    const seen = await preview(support, supportJr)
    expect(seen.members.map((item) => [item.title, item.people.length, item.left])).toEqual([
      ['Analista de Suporte', 1, 0],
      ['Analista de Suporte Jr', 2, 1],
    ])
    expect(seen.members[1]?.seniorityId).toBe(byName.Júnior)
    expect(seen.packages).toHaveLength(3)
    expect(seen.tracks).toEqual([
      { id: 'sales', title: 'Vendas', positionIds: [supportJr], starts: 1, stops: 2 },
    ])
    expect(seen.requests).toBe(1)
  })

  it('refuses without the choices, with an old preview and from who is not in the people team', async () => {
    const missingPackage = await call('POST', '/merges', await mergeBody({ packageFrom: null }))
    expect(missingPackage).toMatchObject({ status: 422, body: { error: 'choice_needed', choice: 'package' } })
    const missingTrack = await call('POST', '/merges', await mergeBody({ tracks: [] }))
    expect(missingTrack).toMatchObject({ status: 422, body: { choice: 'tracks' } })
    const old = await mergeBody()
    await core.upsertPerson(person(id('a9'), 'Rui', { positionId: supportJr }))
    expect(await call('POST', '/merges', old)).toMatchObject({ status: 409, body: { error: 'changed' } })
    expect((await call('POST', '/merges', await mergeBody(), ['employee'])).status).toBe(403)
    expect(await place(ana)).toEqual([supportJr, null])
  })

  it('moves the people, keeps their own seniority and joins the access and the tracks', async () => {
    await merge()
    expect(await place(ana)).toEqual([support, 'Júnior'])
    expect(await place(bia)).toEqual([support, 'Pleno'])
    expect(await place(leo)).toEqual([support, 'Júnior'])
    expect(await place(lia)).toEqual([support, null])
    expect((await packages()).get(support)).toEqual(['crm', 'drive'])
    expect(await audience('sales')).toEqual([support, supportJr])
    expect(updated.sort()).toEqual([lia, ana, bia])
    const catalog = (await call('GET', '/')).body as Catalog
    expect(catalog.positions.map((item) => item.id)).not.toContain(supportJr)
    const { rows } = await pool().query('SELECT 1 FROM timeline_events')
    expect(rows).toHaveLength(0)
  })

  it('sends to the position that stayed whoever still arrives with the old one', async () => {
    await merge()
    const late = id('a8')
    await core.upsertPerson(person(late, 'Nina', { positionId: supportJr }))
    expect(await place(late)).toEqual([support, 'Júnior'])
    const old = (await core.listPositions()).find((item) => item.id === supportJr)
    expect(old).toMatchObject({ title: 'Analista de Suporte', archived: false, mergedInto: support })
    expect(await call('POST', '/', { title: 'analista de suporte jr' })).toMatchObject({
      status: 409,
      body: { existing: { mergedInto: 'Analista de Suporte' } },
    })
    expect((await call('PUT', `/${supportJr}`, { title: 'Outro' })).status).toBe(404)
  })

  it('undoes everything it did', async () => {
    const mergeId = await merge()
    const back = await undoPreview(mergeId)
    expect(back.returning.map((item) => item.name)).toEqual(['Ana', 'Bia'])
    expect(back.separated).toBe(1)
    expect(back.access.losses).toEqual([
      { people: 2, names: ['CRM'] },
      { people: 1, names: ['Drive'] },
    ])
    expect(back.tracks.losses).toEqual([{ people: 1, names: ['Vendas'] }])
    expect((await call('POST', `/merges/${mergeId}/undo`, { key: 'old' })).status).toBe(409)
    expect((await call('POST', `/merges/${mergeId}/undo`, { key: back.key })).status).toBe(200)
    expect(await place(ana)).toEqual([supportJr, null])
    expect(await place(bia)).toEqual([supportJr, 'Pleno'])
    expect(await place(leo)).toEqual([supportJr, null])
    expect((await packages()).get(support)).toEqual(['crm'])
    expect(await audience('sales')).toEqual([supportJr])
    const { merges } = (await call('GET', '/merges')).body as { merges: MergeRecord[] }
    expect(merges).toHaveLength(1)
    expect(merges[0]).toMatchObject({ by: 'Lia', undone: { by: 'Lia' }, covered: false })
    expect(await call('GET', `/merges/${mergeId}/undo`)).toMatchObject({ status: 409 })
  })

  it('keeps what changed after the merge when it is undone', async () => {
    const mergeId = await merge()
    await core.upsertPerson({ ...(await core.getPerson(ana)), positionId: supportFull } as Person)
    await core.upsertPerson({ ...(await core.getPerson(leo)), seniorityId: byName.Sênior } as Person)
    await writePackageItems(pool(), { positionId: support, items: [] })
    const back = await undoPreview(mergeId)
    expect(back).toMatchObject({ staying: 1, keepsPackage: true })
    await call('POST', `/merges/${mergeId}/undo`, { key: back.key })
    expect(await place(ana)).toEqual([supportFull, 'Júnior'])
    expect(await place(leo)).toEqual([supportJr, 'Sênior'])
    expect((await packages()).get(support)).toEqual([])
  })

  it('undoes only from the newest merge backwards', async () => {
    const first = await merge()
    const seen = await preview(support, supportFull)
    const second = await call('POST', '/merges', {
      key: seen.key,
      positionId: supportFull,
      title: 'Atendimento ao cliente',
      members: [
        { positionId: support, seniorityId: null },
        { positionId: supportFull, seniorityId: byName.Pleno as string },
      ],
      packageFrom: support,
      tracks: [{ id: 'sales', keep: false }],
    } satisfies MergeInput)
    expect(second.status).toBe(201)
    expect(await place(ana)).toEqual([supportFull, 'Júnior'])
    const titles = (await core.listPositions()).map((item) => [item.title, item.level, item.mergedInto])
    expect(titles).toEqual([
      ['Atendimento ao cliente', null, supportFull],
      ['Atendimento ao cliente', null, supportFull],
      ['Atendimento ao cliente', null, null],
    ])
    expect(await call('GET', `/merges/${first}/undo`)).toMatchObject({
      status: 409,
      body: { error: 'later_merge' },
    })
    const { merges } = (await call('GET', '/merges')).body as { merges: MergeRecord[] }
    expect(merges.map((item) => item.covered)).toEqual([false, true])
    const newest = merges[0]?.id as string
    await call('POST', `/merges/${newest}/undo`, { key: (await undoPreview(newest)).key })
    expect(await place(ana)).toEqual([support, 'Júnior'])
    await call('POST', `/merges/${first}/undo`, { key: (await undoPreview(first)).key })
    expect(await place(ana)).toEqual([supportJr, null])
    expect((await core.listPositions()).find((item) => item.id === supportFull)).toMatchObject({
      title: 'Atendimento',
      level: 'Pleno',
    })
  })

  it('suggests what to separate, and applies each suggestion as one merge with its own undo', async () => {
    const cleanup = async () =>
      ((await call('GET', '/cleanup')).body as { groups: CleanupGroup[] }).groups.map((group) => [
        group.title,
        group.choice,
        group.members.map((member) => [member.id, member.seniorityId, member.people, member.receiving]),
      ])
    expect(await cleanup()).toEqual([
      [
        'Analista de Suporte',
        'package',
        [
          [support, null, 1, 1],
          [supportJr, byName.Júnior, 2, 1],
        ],
      ],
      ['Atendimento', null, [[supportFull, byName.Pleno, 0, 0]]],
    ])
    await writePackageItems(pool(), { positionId: supportJr, items: [{ systemId: 'crm', scope: null }] })
    expect((await cleanup())[0]?.[1]).toBe('tracks')
    await writeTrackPositions(pool(), 'sales', [support, supportJr])
    const { groups } = (await call('GET', '/cleanup')).body as { groups: CleanupGroup[] }
    expect(groups.map((group) => group.choice)).toEqual([null, null])
    for (const group of groups) {
      const answer = await call('POST', '/merges', {
        key: group.key,
        positionId: group.positionId,
        title: group.title,
        members: group.members.map((member) => ({ positionId: member.id, seniorityId: member.seniorityId })),
        packageFrom: null,
        tracks: [],
      } satisfies MergeInput)
      expect(answer.status).toBe(201)
    }
    expect(await cleanup()).toEqual([])
    expect(await place(ana)).toEqual([support, 'Júnior'])
    expect(await place(bia)).toEqual([support, 'Pleno'])
    expect((await packages()).get(support)).toEqual(['crm'])
    const { merges } = (await call('GET', '/merges')).body as { merges: MergeRecord[] }
    expect(merges).toHaveLength(2)
    const single = merges.find((item) => item.title === 'Atendimento') as MergeRecord
    const { key } = await undoPreview(single.id)
    expect((await call('POST', `/merges/${single.id}/undo`, { key })).status).toBe(200)
    expect((await cleanup()).map(([title]) => title)).toEqual(['Atendimento'])
    expect((await call('GET', '/cleanup', undefined, ['employee'])).status).toBe(403)
  })

  it('separates the seniority of a single position', async () => {
    const seen = await preview(supportJr)
    const answer = await call('POST', '/merges', {
      key: seen.key,
      positionId: supportJr,
      title: 'Suporte técnico',
      members: [{ positionId: supportJr, seniorityId: byName.Júnior as string }],
      packageFrom: null,
      tracks: [],
    } satisfies MergeInput)
    expect(answer.status).toBe(201)
    expect(await place(ana)).toEqual([supportJr, 'Júnior'])
    expect(await place(bia)).toEqual([supportJr, 'Pleno'])
    const taken = await preview(supportFull)
    expect(
      await call('POST', '/merges', {
        key: taken.key,
        positionId: supportFull,
        title: 'Suporte tecnico',
        members: [{ positionId: supportFull, seniorityId: null }],
        packageFrom: null,
        tracks: [],
      } satisfies MergeInput),
    ).toMatchObject({ status: 409, body: { error: 'duplicate_name' } })
  })
})
