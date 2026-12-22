import { z } from 'zod'
import type { Viewer } from '../core/types.js'
import { profilePurpose } from './fields.js'
import type { ProfileSource } from './source.js'

export const educationLevels = [
  'elementary',
  'high_school',
  'technical',
  'undergraduate',
  'specialization',
  'masters',
  'doctorate',
  'course',
] as const
export type EducationLevel = (typeof educationLevels)[number]

export const educationStatuses = ['completed', 'in_progress', 'interrupted'] as const
export type EducationStatus = (typeof educationStatuses)[number]

export const maxEducationEntries = 20
const levelsWithoutCourse: readonly EducationLevel[] = ['elementary', 'high_school']
export const needsCourse = (level: EducationLevel) => !levelsWithoutCourse.includes(level)

const shortText = z.string().trim().min(2).max(160)

const educationShape = z.object({
  level: z.enum(educationLevels),
  course: shortText.nullable(),
  institution: shortText.nullable(),
  status: z.enum(educationStatuses),
  endYear: z.number().int().min(1940).max(2100).nullable(),
})

export const educationInputSchema = educationShape.refine(
  (entry) => entry.course !== null || !needsCourse(entry.level),
  { path: ['course'] },
)
export type EducationInput = z.infer<typeof educationInputSchema>

export const educationEntrySchema = educationShape.extend({ id: z.uuid() })
export type EducationEntry = z.infer<typeof educationEntrySchema>

const storedSchema = z.array(educationEntrySchema)

export function parseEducation(value: string | null): EducationEntry[] {
  return value ? storedSchema.parse(JSON.parse(value)) : []
}

export function sortEducation(entries: readonly EducationEntry[]): EducationEntry[] {
  const rank = (entry: EducationEntry) => (entry.status === 'in_progress' ? 9999 : (entry.endYear ?? 0))
  return [...entries].sort((a, b) => rank(b) - rank(a))
}

export const canEditEducation = (viewer: Viewer, personId: string) =>
  viewer.personId === personId || viewer.roles.includes('people_team')

export type RecordResult<T> =
  | { status: 'ok'; value: T }
  | { status: 'forbidden' | 'not_found' | 'too_many' | 'same_date' | 'invalid_date' }

type Change =
  | { kind: 'add'; input: EducationInput }
  | { kind: 'update'; id: string; input: EducationInput }
  | { kind: 'remove'; id: string }

export async function changeEducation(
  source: ProfileSource,
  viewer: Viewer,
  personId: string,
  change: Change,
): Promise<RecordResult<EducationEntry[]>> {
  if (!canEditEducation(viewer, personId)) return { status: 'forbidden' }
  const outcome: { refused: 'not_found' | 'too_many' | null } = { refused: null }
  const stored = await source.reviseField(viewer, personId, 'education', profilePurpose, (current) => {
    const entries = parseEducation(current)
    if (change.kind === 'add') {
      if (entries.length >= maxEducationEntries) {
        outcome.refused = 'too_many'
        return current
      }
      return JSON.stringify([...entries, { ...change.input, id: globalThis.crypto.randomUUID() }])
    }
    if (!entries.some((entry) => entry.id === change.id)) {
      outcome.refused = 'not_found'
      return current
    }
    const next =
      change.kind === 'remove'
        ? entries.filter((entry) => entry.id !== change.id)
        : entries.map((entry) => (entry.id === change.id ? { ...change.input, id: entry.id } : entry))
    return next.length > 0 ? JSON.stringify(next) : null
  })
  if (outcome.refused) return { status: outcome.refused }
  return { status: 'ok', value: sortEducation(parseEducation(stored)) }
}
