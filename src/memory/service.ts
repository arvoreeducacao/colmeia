import { randomUUID } from 'node:crypto'
import type { AgentActionLog } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { CoreStore } from '../core/store.js'
import type { Viewer } from '../core/types.js'
import type { FieldVault, SealedRef } from '../security/vault.js'
import type { HandlerResult } from '../slack/door.js'
import { AGENT, checkNote, readPreference } from './guard.js'
import {
  MAX_BRIEF_LENGTH,
  MAX_NOTES_PER_PERSON,
  type MemoryNote,
  type MemoryView,
  momentOf,
  NOTE_FIELD,
  type NoteKind,
  type NoteSource,
  noteInputSchema,
  type RefusalReason,
  UNDO_MS,
} from './model.js'
import { MEMORY_PREFIX, memoryText } from './slack.js'
import type { MemoryStore, NoteRow } from './store.js'

export type MemoryErrorCode = 'not_found' | 'forbidden' | 'memory_refused' | 'too_many'

export class MemoryError extends Error {
  constructor(
    readonly code: MemoryErrorCode,
    readonly reason: RefusalReason | null = null,
  ) {
    super(code)
    this.name = 'MemoryError'
  }
}

export type MemoryDeps = {
  store: MemoryStore
  core: Pick<CoreStore, 'getPerson' | 'listEvents'>
  vault: FieldVault
  gateway: ModelGateway
  actions: AgentActionLog
  baseUrl: string
  now?: () => Date
  timeZone?: string
}

export class MemoryService {
  constructor(private readonly deps: MemoryDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  private today(): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: this.deps.timeZone ?? 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(this.now())
  }

  private ref(personId: string, noteId: string): SealedRef {
    return { subject: { kind: 'person', id: personId }, field: NOTE_FIELD, tier: 'personal', scope: noteId }
  }

  canRead(viewer: Viewer, personId: string): boolean {
    return viewer.personId === personId || viewer.roles.includes('people_team')
  }

  private async person(viewer: Viewer, personId: string) {
    const person = await this.deps.core.getPerson(personId)
    if (!person) throw new MemoryError('not_found')
    if (!this.canRead(viewer, personId)) {
      await this.deps.vault.denied(
        { personId: viewer.personId, purpose: 'person_memory' },
        this.ref(personId, personId),
      )
      throw new MemoryError('forbidden')
    }
    return person
  }

  private async purge() {
    await this.deps.store.purge(new Date(this.now().getTime() - UNDO_MS))
  }

  private async notesOf(viewer: Viewer | null, rows: readonly NoteRow[]): Promise<MemoryNote[]> {
    const reader = viewer
      ? { personId: viewer.personId, purpose: 'person_memory' }
      : { agent: AGENT, purpose: 'brief' }
    const texts = await this.deps.vault.read(
      reader,
      rows.map((row) => ({ ...this.ref(row.personId, row.id), sealed: row.content })),
    )
    const names = new Map<string, string>()
    const showAuthor = (row: NoteRow) => viewer !== null && viewer.personId !== row.personId
    for (const row of rows) {
      if (!row.authorId || !showAuthor(row) || names.has(row.authorId)) continue
      const author = await this.deps.core.getPerson(row.authorId)
      if (author) names.set(row.authorId, author.name)
    }
    return rows.map((row, index) => {
      const name = row.authorId ? names.get(row.authorId) : undefined
      return {
        id: row.id,
        kind: row.kind,
        text: texts[index] ?? '',
        source: row.source,
        author: row.authorId && name && showAuthor(row) ? { id: row.authorId, name } : null,
        createdAt: row.createdAt,
      }
    })
  }

  async view(viewer: Viewer, personId: string): Promise<MemoryView> {
    const person = await this.person(viewer, personId)
    await this.purge()
    const [rows, events] = await Promise.all([
      this.deps.store.list(personId),
      this.deps.core.listEvents(viewer, personId),
    ])
    return {
      person: { id: person.id, name: person.name, preferredName: person.preferredName },
      self: viewer.personId === personId,
      moment: momentOf(person, events, this.today()),
      notes: await this.notesOf(viewer, rows),
    }
  }

  private async save(
    personId: string,
    kind: NoteKind,
    text: string,
    source: NoteSource,
    authorId: string | null,
  ): Promise<NoteRow> {
    if ((await this.deps.store.count(personId)) >= MAX_NOTES_PER_PERSON) throw new MemoryError('too_many')
    const id = randomUUID()
    return this.deps.store.insert(
      {
        id,
        personId,
        kind,
        content: await this.deps.vault.seal(this.ref(personId, id), text),
        source,
        authorId,
      },
      this.now(),
    )
  }

  async add(viewer: Viewer, personId: string, raw: unknown): Promise<MemoryNote> {
    const input = noteInputSchema.parse(raw)
    await this.person(viewer, personId)
    const refused = await checkNote(this.deps.gateway, this.deps.actions, {
      personId,
      kind: input.kind,
      text: input.text,
    })
    if (refused) throw new MemoryError('memory_refused', refused)
    await this.purge()
    const self = viewer.personId === personId
    const row = await this.save(
      personId,
      input.kind,
      input.text,
      self ? 'person' : 'people_team',
      viewer.personId,
    )
    const [note] = await this.notesOf(viewer, [row])
    if (!note) throw new MemoryError('not_found')
    return note
  }

  private async noteOf(viewer: Viewer, personId: string, noteId: string): Promise<NoteRow> {
    await this.person(viewer, personId)
    const note = await this.deps.store.get(noteId)
    if (!note || note.personId !== personId) throw new MemoryError('not_found')
    return note
  }

  async remove(viewer: Viewer, personId: string, noteId: string): Promise<{ undoUntil: string }> {
    const note = await this.noteOf(viewer, personId, noteId)
    const at = this.now()
    if (note.removedAt || !(await this.deps.store.remove(note.id, viewer.personId, at)))
      throw new MemoryError('not_found')
    return { undoUntil: new Date(at.getTime() + UNDO_MS).toISOString() }
  }

  async restore(viewer: Viewer, personId: string, noteId: string): Promise<MemoryNote> {
    const note = await this.noteOf(viewer, personId, noteId)
    const since = new Date(this.now().getTime() - UNDO_MS)
    if (!(await this.deps.store.restore(note.id, viewer.personId, since))) throw new MemoryError('not_found')
    const [restored] = await this.notesOf(viewer, [{ ...note, removedAt: null, removedBy: null }])
    if (!restored) throw new MemoryError('not_found')
    return restored
  }

  async brief(personId: string): Promise<string | null> {
    const rows = await this.deps.store.list(personId, ['preference'])
    if (rows.length === 0) return null
    const texts = (await this.notesOf(null, rows.slice(-8))).map((note) => note.text.trim()).filter(Boolean)
    if (texts.length === 0) return null
    return `Preferences the person shared: ${texts.join(' ')}`.slice(0, MAX_BRIEF_LENGTH)
  }

  async fromSlack(viewer: Viewer, text: string): Promise<HandlerResult & { subjectRef: string }> {
    const subjectRef = `${MEMORY_PREFIX}${viewer.personId}`
    const answer = (message: string) => ({
      subjectRef,
      status: 'answered',
      forget: true,
      messages: [{ text: message }],
    })
    const reading = await readPreference(this.deps.gateway, this.deps.actions, {
      personId: viewer.personId,
      text,
    })
    if (reading.status === 'refused') return answer(memoryText.refused)
    if (reading.status === 'empty') return answer(memoryText.empty)
    const page = `${this.deps.baseUrl}/me/memory`
    try {
      await this.save(viewer.personId, 'preference', reading.note, 'agent', null)
    } catch (error) {
      if (error instanceof MemoryError && error.code === 'too_many') return answer(memoryText.full(page))
      throw error
    }
    return answer(memoryText.saved(reading.note, page))
  }
}
