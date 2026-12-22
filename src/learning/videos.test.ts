import type { S3Client } from '@aws-sdk/client-s3'
import { describe, expect, it } from 'vitest'
import { createLearningModule } from './index.js'
import { InMemoryLearningRepository } from './repository.js'
import { asViewer, employee, ids, memoryPeople, memoryTimeline, peopleTeam, person } from './testing.js'
import { createS3VideoStore, maxVideoBytes, partBytes, type VideoStore } from './videos.js'

const mp4 = (size = 32) => {
  const bytes = new Uint8Array(size)
  bytes.set(new TextEncoder().encode('ftypisom'), 4)
  return bytes
}

function memoryStore() {
  const open = new Map<string, { key: string; parts: Map<number, number> }>()
  const stored = new Map<string, number>()
  const store: VideoStore = {
    open: async (key) => {
      const id = `upload/${open.size + 1}+x`
      open.set(id, { key, parts: new Map() })
      return id
    },
    part: async (key, id, number, bytes) => {
      const upload = open.get(id)
      if (upload?.key !== key) throw new Error('no such upload')
      upload.parts.set(number, bytes.length)
      return `"tag-${number}"`
    },
    finish: async (key, id, parts) => {
      const upload = open.get(id)
      if (upload?.key !== key || upload.parts.size !== parts.length) throw new Error('no such upload')
      stored.set(
        key,
        [...upload.parts.values()].reduce((sum, size) => sum + size, 0),
      )
      open.delete(id)
    },
    cancel: async (_key, id) => void open.delete(id),
    exists: async (key) => stored.has(key),
  }
  return { store, open, stored }
}

function setup(videos?: VideoStore) {
  const learning = createLearningModule({
    people: memoryPeople([person(ids.peopleLead, 'Lia Fontes'), person(ids.bruno, 'Bruno Tavares')]),
    timeline: memoryTimeline(),
    repository: new InMemoryLearningRepository([]),
    videos,
    files: { link: async (key) => `https://files.example/${key}?signed`, read: async () => '' },
  })
  const as = (viewer = peopleTeam) => asViewer(learning.routes, viewer)
  const post = (path: string, body: unknown, viewer = peopleTeam, method = 'POST') =>
    as(viewer).request(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const put = (name: string, number: number, uploadId: string, bytes: Uint8Array<ArrayBuffer>) =>
    as().request(`/uploads/${name}/parts/${number}?upload=${encodeURIComponent(uploadId)}`, {
      method: 'PUT',
      body: bytes,
    })
  const start = async () =>
    (await (await post('/uploads', { type: 'video/mp4', size: 40 })).json()) as {
      name: string
      uploadId: string
    }
  const send = async () => {
    const { name, uploadId } = await start()
    const { tag } = (await (await put(name, 1, uploadId, mp4())).json()) as { tag: string }
    const done = await post(`/uploads/${name}/finish`, { uploadId, parts: [{ number: 1, tag }] })
    return ((await done.json()) as { file: string }).file
  }
  return { as, post, put, start, send }
}

const item = (file: string) => ({ kind: 'video', title: 'Boas-vindas', file, minutes: 3, required: true })

describe('videos stored while a track is built', () => {
  it('stores a video under a name of the server and plays it in the track', async () => {
    const { store, stored } = memoryStore()
    const app = setup(store)
    const file = await app.send()
    expect(file).toMatch(/^uploads\/videos\/[0-9a-f-]{36}\.mp4$/)
    expect(stored.get(file)).toBe(32)
    const draft = await app.post('/tracks/drafts', { title: 'Chegada', audience: { kind: 'everyone' } })
    const { id } = (await draft.json()) as { id: string }
    const added = await app.post(`/tracks/${id}/build/items`, item(file))
    expect(added.status).toBe(201)
    const build = (await added.json()) as {
      uploads: boolean
      items: { id: string; file: string; url: null }[]
    }
    expect(build).toMatchObject({ uploads: true, items: [{ file, url: null }] })
    const lesson = build.items[0]?.id
    const preview = await app.as().request(`/tracks/${id}/lessons/${lesson}/files/video`)
    expect(preview.headers.get('location')).toBe(`https://files.example/${file}?signed`)
    await app.post(`/tracks/${id}/build/publish`, {})
    const watched = await app.as(employee).request(`/tracks/${id}/lessons/${lesson}/files/video`)
    expect(watched.status).toBe(302)
    const done = await app.post(`/tracks/${id}/lessons/${lesson}/complete`, { answers: {} }, employee)
    expect(done.status).toBe(200)
  })

  it('refuses a file that was not uploaded or lives in another folder', async () => {
    const app = setup(memoryStore().store)
    const draft = await app.post('/tracks/drafts', { title: 'Chegada', audience: { kind: 'everyone' } })
    const { id } = (await draft.json()) as { id: string }
    const add = async (body: unknown) => (await app.post(`/tracks/${id}/build/items`, body)).status
    expect(await add(item(`uploads/videos/${crypto.randomUUID()}.mp4`))).toBe(422)
    expect(await add(item('conduct/training.mp4'))).toBe(400)
    expect(await add({ ...item(await app.send()), url: 'https://example.com/a' })).toBe(400)
  })

  it('checks the type, the size, the content and the order of the parts', async () => {
    const app = setup(memoryStore().store)
    const open = async (type: string, size: number) => (await app.post('/uploads', { type, size })).status
    expect(await open('video/quicktime', 10)).toBe(422)
    expect(await open('text/html', 10)).toBe(422)
    expect(await open('video/mp4', maxVideoBytes + 1)).toBe(422)
    expect(await open('video/mp4', maxVideoBytes)).toBe(201)
    const { name, uploadId } = await app.start()
    expect((await app.put(name, 1, uploadId, new Uint8Array(32))).status).toBe(422)
    expect((await app.put(name, 1, uploadId, mp4(partBytes + 1))).status).toBe(413)
    expect((await app.put(name, maxVideoBytes / partBytes + 1, uploadId, mp4())).status).toBe(404)
    expect((await app.put('training.mp4', 1, uploadId, mp4())).status).toBe(404)
    const parts = [{ number: 2, tag: 'a' }]
    expect((await app.post(`/uploads/${name}/finish`, { uploadId, parts })).status).toBe(422)
  })

  it('gives up an upload on request', async () => {
    const { store, open, stored } = memoryStore()
    const app = setup(store)
    const { name, uploadId } = await app.start()
    expect(open.size).toBe(1)
    expect((await app.post(`/uploads/${name}/cancel`, { uploadId })).status).toBe(200)
    expect(open.size + stored.size).toBe(0)
  })

  it('is only for the people team, and off without the storage', async () => {
    const { store, open } = memoryStore()
    const admin = { ...peopleTeam, roles: ['admin' as const] }
    const body = { type: 'video/mp4', size: 10 }
    for (const viewer of [employee, admin])
      expect((await setup(store).post('/uploads', body, viewer)).status).toBe(403)
    expect(open.size).toBe(0)
    expect((await setup().post('/uploads', body)).status).toBe(409)
  })

  it('asks the storage for the account key and never replaces a file', async () => {
    const sent: { name: string; input: Record<string, unknown> }[] = []
    const client = {
      send: async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
        sent.push({ name: command.constructor.name, input: command.input })
        return { UploadId: 'u1', ETag: 'e1' }
      },
    } as unknown as Pick<S3Client, 'send'>
    const store = createS3VideoStore('videos', 'key-1', client)
    const id = await store.open('uploads/videos/a.mp4', 'video/mp4')
    const tag = await store.part('uploads/videos/a.mp4', id, 1, mp4())
    await store.finish('uploads/videos/a.mp4', id, [{ number: 1, tag }])
    expect(sent[0]?.input).toMatchObject({ ServerSideEncryption: 'aws:kms', SSEKMSKeyId: 'key-1' })
    expect(sent[2]?.input).toMatchObject({
      IfNoneMatch: '*',
      MultipartUpload: { Parts: [{ PartNumber: 1, ETag: 'e1' }] },
    })
  })
})
