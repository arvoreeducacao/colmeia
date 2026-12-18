import { z } from 'zod'
import type { Person } from '../core/types.js'

export const MAX_TRANSCRIPT_CHARS = 900_000
export const MAX_LINES = 20_000
export const MAX_LINE_TEXT = 100_000

const lineSecond = z.union([z.number().finite().min(0).max(31_536_000), z.iso.datetime({ offset: true })])

export const transcriptLineSchema = z.object({
  speaker: z.string().trim().min(1).max(200),
  email: z.email().nullable().optional(),
  at: lineSecond,
  text: z.string().trim().min(1).max(MAX_LINE_TEXT),
})

export type TranscriptLine = z.infer<typeof transcriptLineSchema>

export function lineSeconds(at: TranscriptLine['at'], startedAt: string): number {
  if (typeof at === 'number') return Math.round(at)
  const seconds = Math.round((Date.parse(at) - Date.parse(startedAt)) / 1000)
  return Number.isFinite(seconds) ? Math.max(0, seconds) : 0
}

const clock = (seconds: number) => {
  const minutes = Math.floor(seconds / 60)
  return `${String(minutes).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

const flat = (value: string) => value.replace(/\s+/g, ' ').trim()

export function renderLines(
  lines: readonly TranscriptLine[],
  startedAt: string,
  byEmail: ReadonlyMap<string, Person>,
): string {
  return lines
    .map((line) => {
      const person = line.email ? byEmail.get(line.email.toLowerCase()) : undefined
      const email = person ? person.workEmail.toLowerCase() : (line.email?.toLowerCase() ?? null)
      const name = flat(person ? person.name : line.speaker)
      const who = email ? `${name} <${email}>` : name
      return `[${clock(lineSeconds(line.at, startedAt))}] ${who}: ${flat(line.text)}`
    })
    .join('\n')
}
