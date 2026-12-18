import { z } from 'zod'
import { fetchJsonOr } from '../../api/fetch-json.js'
import type { Session } from '../../session/session.js'

export const noteKinds = ['preference', 'profile', 'moment', 'history'] as const
export type NoteKind = (typeof noteKinds)[number]

const noteSchema = z.object({
  id: z.string(),
  kind: z.enum(noteKinds),
  text: z.string(),
  source: z.enum(['people_team', 'person', 'agent']),
  author: z.object({ id: z.string(), name: z.string() }).nullable(),
  createdAt: z.string(),
})
export type MemoryNote = z.infer<typeof noteSchema>

const momentSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('arriving'), on: z.string() }),
  z.object({ kind: z.literal('first_month'), since: z.string() }),
  z.object({ kind: z.literal('tenure'), since: z.string() }),
  z.object({ kind: z.literal('probation'), until: z.string() }),
  z.object({ kind: z.literal('team_changed'), on: z.string() }),
  z.object({ kind: z.literal('position_changed'), on: z.string() }),
])
export type MomentFact = z.infer<typeof momentSchema>

export const memorySchema = z.object({
  person: z.object({ id: z.string(), name: z.string(), preferredName: z.string().nullable() }),
  self: z.boolean(),
  moment: z.array(momentSchema),
  notes: z.array(noteSchema),
})
export type Memory = z.infer<typeof memorySchema>

export class MemoryWriteError extends Error {
  constructor(readonly code: 'memory_refused' | 'too_many' | 'failed') {
    super(code)
  }
}

const dev = import.meta.env.DEV
const pathOf = (personId: string) => `/api/memory/${encodeURIComponent(personId)}`

export function exampleMemory(session: Session, personId: string): Memory {
  const self = personId === session.person.id
  const name = self ? session.person.name : 'Juliana Souza'
  return {
    person: { id: personId, name, preferredName: null },
    self,
    moment: [
      { kind: 'first_month', since: '2026-12-02' },
      { kind: 'probation', until: '2027-03-01' },
    ],
    notes: [
      {
        id: 'example-1',
        kind: 'preference',
        text: 'Prefere ser chamada pelo apelido.',
        source: 'agent',
        author: null,
        createdAt: '2026-12-04T13:00:00.000Z',
      },
      {
        id: 'example-2',
        kind: 'preference',
        text: 'Gosta de mensagens curtas, sem áudio.',
        source: 'people_team',
        author: self ? null : { id: session.person.id, name: session.person.name },
        createdAt: '2026-12-03T13:00:00.000Z',
      },
      {
        id: 'example-3',
        kind: 'profile',
        text: 'Trabalha de Recife, remoto.',
        source: 'people_team',
        author: self ? null : { id: session.person.id, name: session.person.name },
        createdAt: '2026-12-02T13:00:00.000Z',
      },
    ],
  }
}

export const loadMemory =
  (personId: string, session: Session) =>
  (signal: AbortSignal): Promise<Memory> =>
    fetchJsonOr(pathOf(personId), memorySchema, {
      signal,
      fallback: dev ? () => exampleMemory(session, personId) : undefined,
    })

async function send(path: string, init: RequestInit): Promise<unknown> {
  const response = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    headers: { accept: 'application/json', 'content-type': 'application/json', ...init.headers },
  })
  if (response.ok) return response.json()
  const body = (await response.json().catch(() => null)) as { error?: string } | null
  if (response.status === 422 && body?.error === 'memory_refused')
    throw new MemoryWriteError('memory_refused')
  if (response.status === 409 && body?.error === 'too_many') throw new MemoryWriteError('too_many')
  throw new MemoryWriteError('failed')
}

export async function addNote(personId: string, kind: NoteKind, text: string): Promise<MemoryNote> {
  return noteSchema.parse(
    await send(`${pathOf(personId)}/notes`, { method: 'POST', body: JSON.stringify({ kind, text }) }),
  )
}

export async function removeNote(personId: string, noteId: string): Promise<void> {
  await send(`${pathOf(personId)}/notes/${encodeURIComponent(noteId)}`, { method: 'DELETE' })
}

export async function restoreNote(personId: string, noteId: string): Promise<MemoryNote> {
  return noteSchema.parse(
    await send(`${pathOf(personId)}/notes/${encodeURIComponent(noteId)}/restore`, { method: 'POST' }),
  )
}
