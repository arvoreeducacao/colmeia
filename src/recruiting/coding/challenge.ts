export const CODING_MODELS = [
  'anthropic/claude-sonnet-5.5',
  'anthropic/claude-opus-5.5',
  'anthropic/claude-haiku-5.5',
] as const
export type CodingModel = (typeof CODING_MODELS)[number]
export const CODING_FORMATS = ['live', 'home'] as const
export type CodingFormat = (typeof CODING_FORMATS)[number]

import { z } from 'zod'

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

const fileSchema = z.object({ path: filePath, content: z.string().max(MAX_FILE_SIZE) })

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

export const challengeInputSchema = z.object({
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
  budgetUsd: z.number().min(0.5).max(50).default(5),
  traps: z
    .array(trapSchema)
    .max(20)
    .default([])
    .refine((traps) => new Set(traps.map((trap) => trap.label)).size === traps.length, {
      message: 'two traps have the same label',
    }),
})

export type ChallengeInput = z.infer<typeof challengeInputSchema>
export type ChallengeCheck = z.infer<typeof checkSchema>
export type ChallengeTrap = z.infer<typeof trapSchema>

export type ChallengeStatus = 'draft' | 'checking' | 'error' | 'active' | 'archived'

export type ChallengeCheckItem = {
  key: 'reference_passes' | 'starter_fails' | 'no_secrets'
  ok: boolean
  detail: string
}

export type ChallengeCheckReport = { items: ChallengeCheckItem[]; checkedAt: string }

export type Challenge = ChallengeInput & {
  id: string
  status: ChallengeStatus
  referenceFiles: { path: string; content: string }[]
  checkReport: ChallengeCheckReport | null
  checkTaskArn: string | null
  createdAt: string
}

export type ListedChallenge = Omit<Challenge, 'starterFiles' | 'hiddenFiles' | 'referenceFiles'> & {
  starterFiles: { path: string }[]
  hiddenFiles: { path: string }[]
}

export const HIDDEN_DIR = '.colmeia-checks'
