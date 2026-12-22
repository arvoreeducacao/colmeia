import { z } from 'zod'

export const CHALLENGE_LEVELS = ['junior', 'mid', 'senior'] as const
export const CHALLENGE_KINDS = ['code', 'screen'] as const

export const CODING_MODELS = [
  'anthropic/claude-sonnet-5.5',
  'anthropic/claude-opus-5.5',
  'anthropic/claude-haiku-5.5',
] as const
export type CodingModel = (typeof CODING_MODELS)[number]
export const CODING_FORMATS = ['live', 'home'] as const
export type CodingFormat = (typeof CODING_FORMATS)[number]

const filePath = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .refine((path) => !path.startsWith('/') && !path.split('/').includes('..') && !path.includes('\0'), {
    message: 'the path must stay inside the workspace',
  })

export const MAX_FILE_SIZE = 3_000_000
export const MAX_FILES_SIZE = 5_000_000

const fileSchema = z.object({
  path: filePath,
  content: z.string().max(MAX_FILE_SIZE),
  encoding: z.literal('base64').optional(),
})

export const filesSchema = z
  .array(fileSchema)
  .max(300)
  .refine((files) => files.reduce((total, file) => total + file.content.length, 0) <= MAX_FILES_SIZE, {
    message: 'the files are too large',
  })
  .refine((files) => new Set(files.map((file) => file.path)).size === files.length, {
    message: 'two files have the same path',
  })

export const checkSchema = z.object({
  name: z.string().trim().min(1).max(200),
  command: z.string().trim().min(1).max(2_000),
})

export const trapSchema = z.object({
  label: z.string().trim().min(1).max(400),
  description: z.string().trim().max(2_000).default(''),
})

const areaSchema = z
  .string()
  .trim()
  .max(40)
  .transform((area) => area.replace(/\s+/g, ' ') || null)
  .nullable()

export const challengeClassesSchema = z.object({
  area: areaSchema.default(null),
  level: z.enum(CHALLENGE_LEVELS).nullable().default(null),
  kind: z.enum(CHALLENGE_KINDS).default('code'),
})

export const challengeInputSchema = challengeClassesSchema.extend({
  title: z.string().trim().min(1).max(200),
  brief: z.string().trim().min(1).max(20_000),
  starterFiles: filesSchema.refine((files) => files.length > 0, { message: 'add at least one starter file' }),
  setupCommand: z.string().trim().min(1).max(2_000).nullable().default(null),
  visibleCommand: z.string().trim().min(1).max(2_000).nullable().default(null),
  hiddenFiles: filesSchema.default([]),
  checks: z.array(checkSchema).min(1).max(30),
  rubric: z.string().trim().min(1).max(10_000),
  model: z.string().trim().min(1).max(100).default('anthropic/claude-sonnet-5.5'),
  durationMinutes: z.number().int().min(5).max(600).default(90),
  budgetUsd: z.number().min(0.5).max(100).default(5),
  traps: z
    .array(trapSchema)
    .max(20)
    .default([])
    .refine((traps) => new Set(traps.map((trap) => trap.label)).size === traps.length, {
      message: 'two traps have the same label',
    }),
})

export const challengeSettingsSchema = challengeInputSchema.pick({
  title: true,
  area: true,
  level: true,
  kind: true,
  durationMinutes: true,
  budgetUsd: true,
  model: true,
  visibleCommand: true,
  checks: true,
})
export type ChallengeSettings = z.infer<typeof challengeSettingsSchema>

export type ChallengeInput = z.infer<typeof challengeInputSchema>
export type ChallengeCheck = z.infer<typeof checkSchema>
export type ChallengeTrap = z.infer<typeof trapSchema>

export type ChallengeStatus = 'draft' | 'checking' | 'error' | 'active' | 'archived'

export type ChallengeCheckItem = {
  key:
    | 'reference_passes'
    | 'has_reference'
    | 'starter_fails'
    | 'no_secrets'
    | 'no_loose_answers'
    | 'brief_is_clean'
  ok: boolean
  detail: string
}

const WARNINGS: readonly ChallengeCheckItem['key'][] = ['has_reference', 'no_loose_answers', 'brief_is_clean']

export const canPublish = (items: readonly ChallengeCheckItem[]) =>
  items.length > 0 && items.every((item) => item.ok || WARNINGS.includes(item.key))

export type ChallengeCheckReport = { items: ChallengeCheckItem[]; checkedAt: string }

export type Challenge = ChallengeInput & {
  id: string
  status: ChallengeStatus
  referenceFiles: { path: string; content: string }[]
  checkReport: ChallengeCheckReport | null
  checkTaskArn: string | null
  createdAt: string
}

const BRIEF_FILE = 'CHALLENGE.md'

export function candidateFiles({
  brief,
  starterFiles,
}: Pick<Challenge, 'brief' | 'starterFiles'>): Challenge['starterFiles'] {
  const text = brief.trim()
  const there = starterFiles.some(
    (file) => file.path.toLowerCase() === BRIEF_FILE.toLowerCase() || file.content.trim() === text,
  )
  return text && !there ? [...starterFiles, { path: BRIEF_FILE, content: `${text}\n` }] : starterFiles
}

export type ListedChallenge = Omit<Challenge, 'starterFiles' | 'hiddenFiles' | 'referenceFiles'> & {
  starterFiles: { path: string }[]
  hiddenFiles: { path: string }[]
  usage: ChallengeUsage
}

export type ChallengeUsage = { attempts: number; averagePassed: number | null }

export const HIDDEN_DIR = '.colmeia-checks'
