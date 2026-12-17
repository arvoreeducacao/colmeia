import { randomUUID } from 'node:crypto'
import type { Pool } from '../db/pool.js'
import { type Finding, findingSchema, type Note } from './model.js'

export type InsightStore = {
  latest(): Promise<Note | null>
  save(week: string, findings: Finding[]): Promise<Note>
  update(noteId: string, findings: Finding[]): Promise<void>
}

type NoteRow = { id: string; week: string; created_at: Date; findings: unknown }

const toNote = (row: NoteRow): Note => ({
  id: row.id,
  week: row.week,
  createdAt: row.created_at.toISOString(),
  findings: findingSchema.array().parse(row.findings),
})

export function createPostgresInsightStore(pool: Pool): InsightStore {
  return {
    async latest() {
      const { rows } = await pool.query<NoteRow>(
        `SELECT id, to_char(week, 'YYYY-MM-DD') AS week, created_at, findings
         FROM insights_notes ORDER BY week DESC LIMIT 1`,
      )
      return rows[0] ? toNote(rows[0]) : null
    },
    async save(week, findings) {
      const { rows } = await pool.query<NoteRow>(
        `INSERT INTO insights_notes (id, week, findings) VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (week) DO UPDATE SET findings = insights_notes.findings
         RETURNING id, to_char(week, 'YYYY-MM-DD') AS week, created_at, findings`,
        [randomUUID(), week, JSON.stringify(findings)],
      )
      return toNote(rows[0] as NoteRow)
    },
    async update(noteId, findings) {
      await pool.query('UPDATE insights_notes SET findings = $2::jsonb WHERE id = $1', [
        noteId,
        JSON.stringify(findings),
      ])
    },
  }
}

export function createMemoryInsightStore(now: () => Date = () => new Date()): InsightStore {
  const notes: Note[] = []
  return {
    async latest() {
      return [...notes].sort((a, b) => b.week.localeCompare(a.week))[0] ?? null
    },
    async save(week, findings) {
      const existing = notes.find((note) => note.week === week)
      if (existing) return existing
      const note = { id: randomUUID(), week, createdAt: now().toISOString(), findings }
      notes.push(note)
      return note
    },
    async update(noteId, findings) {
      const note = notes.find((item) => item.id === noteId)
      if (note) note.findings = findings
    },
  }
}
