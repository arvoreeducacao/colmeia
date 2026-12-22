import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CoreStore } from '../core/store.js'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { createTestVault } from '../security/testing.js'
import { trackSchema } from './content.js'
import { createPostgresLearningRepository } from './postgres.js'
import type { LearningRepository } from './repository.js'
import { ids, person, sampleTrack } from './testing.js'

const completion = (personId: string, lessonId: string, completedAt: string, trackId = 'basics') => ({
  personId,
  trackId,
  lessonId,
  completedAt,
})

describe.skipIf(!testDatabaseUrl)('postgres learning repository', () => {
  let close: () => Promise<void>
  let repository: LearningRepository
  let make: (defaults: ReturnType<typeof sampleTrack>[]) => LearningRepository

  beforeAll(async () => {
    const db = await openTestDatabase()
    close = db.close
    const core = new CoreStore(db.pool, await createTestVault(db.pool))
    await core.upsertPerson(person(ids.ana, 'Ana Teste'))
    await core.upsertPerson(person(ids.bruno, 'Bruno Teste'))
    make = (defaults) => createPostgresLearningRepository(db.pool, defaults)
    repository = make([sampleTrack(), sampleTrack({ id: 'security', title: 'Segurança' })])
  })

  afterAll(async () => {
    await close()
  })

  it('lists the default tracks until one is saved, then the saved version first in place', async () => {
    expect((await repository.listTracks()).map((track) => track.title)).toEqual(['Básico', 'Segurança'])
    await repository.saveTrack(trackSchema.parse(sampleTrack({ id: 'security', title: 'Segurança 2' })))
    await repository.saveTrack(trackSchema.parse(sampleTrack({ id: 'extra', title: 'Extra' })))
    const tracks = await repository.listTracks()
    expect(tracks.map((track) => track.title)).toEqual(['Básico', 'Segurança 2', 'Extra'])
    expect(tracks[1]).toEqual(trackSchema.parse(sampleTrack({ id: 'security', title: 'Segurança 2' })))
  })

  it('follows a changed default for a track nobody saved', async () => {
    const changed = make([sampleTrack({ title: 'Básico novo' })])
    expect((await changed.listTracks()).map((track) => track.title)).toEqual([
      'Básico novo',
      'Segurança 2',
      'Extra',
    ])
  })

  it('deletes a draft and keeps a published track', async () => {
    const draft = trackSchema.parse(sampleTrack({ id: 'draft', status: 'draft', units: [] }))
    await repository.saveTrack(draft)
    await repository.deleteDraft('extra')
    expect((await repository.listTracks()).map((track) => track.id)).toEqual([
      'basics',
      'security',
      'extra',
      'draft',
    ])
    await repository.deleteDraft('draft')
    expect((await repository.listTracks()).map((track) => track.id)).toEqual(['basics', 'security', 'extra'])
  })

  it('keeps the first completion of a lesson and lists them per person', async () => {
    await repository.addLessonCompletion(completion(ids.ana, 'one', '2026-12-10T12:00:00.000Z'))
    await repository.addLessonCompletion(completion(ids.ana, 'one', '2026-12-11T12:00:00.000Z'))
    await repository.addLessonCompletion(completion(ids.ana, 'two', '2026-12-12T12:00:00.000Z'))
    await repository.addLessonCompletion(completion(ids.bruno, 'one', '2026-12-13T12:00:00.000Z'))
    expect(await repository.listLessonCompletions(ids.ana)).toEqual([
      completion(ids.ana, 'one', '2026-12-10T12:00:00.000Z'),
      completion(ids.ana, 'two', '2026-12-12T12:00:00.000Z'),
    ])
    expect(await repository.listLessonCompletions()).toHaveLength(3)
    expect(await repository.listLessonCompletions('not-a-person')).toEqual([])
  })

  it('keeps the best first try of a lesson done again', async () => {
    const at = '2026-12-10T12:00:00.000Z'
    for (const firstTry of [1, 3, 2]) {
      await repository.addLessonCompletion({ ...completion(ids.ana, 'three', at), firstTry })
    }
    const own = await repository.listLessonCompletions(ids.ana)
    expect(own.find((item) => item.lessonId === 'three')).toMatchObject({ completedAt: at, firstTry: 3 })
  })

  it('keeps one track type per name, whatever the case', async () => {
    const first = { id: 'march', name: 'Ação de março' }
    expect(await repository.addTrackType(first, ids.ana)).toEqual(first)
    expect(await repository.addTrackType({ id: 'other', name: 'AÇÃO de março' }, ids.ana)).toEqual(first)
    expect(await repository.listTrackTypes()).toEqual([first])
  })

  it('records a track completion once per person and filters by track', async () => {
    const first = {
      id: '00000000-0000-4000-9500-000000000001',
      personId: ids.ana,
      trackId: 'security',
      completedAt: '2026-12-12T12:00:00.000Z',
    }
    expect(await repository.addTrackCompletion(first)).toEqual(first)
    expect(
      await repository.addTrackCompletion({
        ...first,
        id: '00000000-0000-4000-9500-000000000002',
        completedAt: '2026-12-14T12:00:00.000Z',
      }),
    ).toEqual(first)
    await repository.addTrackCompletion({
      id: '00000000-0000-4000-9500-000000000003',
      personId: ids.bruno,
      trackId: 'basics',
      completedAt: '2026-12-13T12:00:00.000Z',
    })
    expect(await repository.listTrackCompletions('security')).toEqual([first])
    expect(await repository.listTrackCompletions()).toHaveLength(2)
  })
})
