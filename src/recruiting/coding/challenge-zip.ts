import { z } from 'zod'
import { type Inflate, readZip, type ZipEntry, ZipError } from '../../careers/pages/zip.js'
import {
  CHALLENGE_KINDS,
  CHALLENGE_LEVELS,
  type ChallengeInput,
  challengeInputSchema,
  filesSchema,
  HIDDEN_DIR,
  MAX_FILE_SIZE,
  trapSchema,
} from './challenge.js'

export const CHALLENGE_ZIP_BYTES = 20 * 1024 * 1024
const MAX_ENTRIES = 2_000
const MAX_CONTENT_BYTES = 40 * 1024 * 1024

const IGNORED_SEGMENTS = new Set([
  '__MACOSX',
  '.git',
  'node_modules',
  '.venv',
  'venv',
  '__pycache__',
  '.pytest_cache',
  'dist',
  '.next',
])
const IGNORED_FILES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini'])
const MANIFESTS = ['colmeia.json', 'seedling.json']
const BRIEFS = ['challenge.md', 'statement.md', 'enunciado.md', 'desafio.md', 'readme.md']
const RUBRICS = ['rubric.md', 'rubrica.md']
const HIDDEN_SEGMENTS = new Set([
  HIDDEN_DIR,
  'hidden-tests',
  'hidden_tests',
  'hidden',
  'testes-ocultos',
  'testes_ocultos',
])
const REFERENCE_SEGMENTS = new Set([
  'solution',
  'reference',
  'solucao',
  'solução',
  'referencia',
  'referência',
  'gabarito',
  '_gabaritos',
])
const TEAM_SEGMENTS = new Set(['defense', 'defesa', 'interviewer', 'team', 'time'])

export const DEFAULT_RUBRIC =
  'Weigh correctness first, as the hidden checks show. Then weigh how clear and small the changes are, whether the candidate read the brief to the end, and how well they directed and checked the AI agent.'

export const challengeZipErrorCodes = [
  'too_large',
  'not_zip',
  'encrypted',
  'unsupported',
  'unsafe_path',
  'too_many_files',
  'file_too_large',
  'bad_manifest',
  'missing_brief',
  'no_starter',
  'no_hidden_checks',
  'invalid',
] as const
export type ChallengeZipErrorCode = (typeof challengeZipErrorCodes)[number]

export class ChallengeZipError extends Error {
  constructor(
    readonly code: ChallengeZipErrorCode,
    readonly files: string[] = [],
  ) {
    super(`challenge zip: ${code}${files.length ? ` (${files.join(', ')})` : ''}`)
  }
}

const manifestSchema = z.object({
  title: z.string().trim().min(1).max(200),
  minutes: z.number().int().min(5).max(600).optional(),
  area: z.string().trim().max(40).optional(),
  level: z.enum(CHALLENGE_LEVELS).optional(),
  kind: z.enum(CHALLENGE_KINDS).optional(),
  model: z.string().trim().min(1).max(100).optional(),
  budgetUsd: z.number().min(0.5).max(100).optional(),
  setup: z.string().trim().min(1).max(2_000).optional(),
  test: z.string().trim().min(1).max(2_000).optional(),
  runtime: z.enum(['node', 'python']).optional(),
  checks: z
    .array(
      z.object({ name: z.string().trim().min(1).max(200), command: z.string().trim().min(1).max(2_000) }),
    )
    .min(1)
    .max(30)
    .optional(),
  traps: z.array(trapSchema).max(20).optional(),
})

export type ImportedChallenge = {
  input: ChallengeInput
  referenceFiles: { path: string; content: string }[]
  ignored: string[]
}

type Role = 'manifest' | 'brief' | 'rubric' | 'hidden' | 'reference' | 'team' | 'starter'

function classify(path: string): { role: Role; path: string } {
  const parts = path.split('/')
  const lower = parts.map((part) => part.toLowerCase())
  if (parts.length === 1) {
    if (MANIFESTS.includes(lower[0] as string)) return { role: 'manifest', path }
    if (BRIEFS.includes(lower[0] as string)) return { role: 'brief', path }
    if (RUBRICS.includes(lower[0] as string)) return { role: 'rubric', path }
  }
  const hidden = lower.findIndex((part) => HIDDEN_SEGMENTS.has(part))
  if (hidden >= 0) return { role: 'hidden', path: [HIDDEN_DIR, ...parts.slice(hidden + 1)].join('/') }
  const reference = lower.findIndex((part) => REFERENCE_SEGMENTS.has(part))
  if (reference >= 0) return { role: 'reference', path: parts.slice(reference + 1).join('/') }
  if (lower.some((part) => TEAM_SEGMENTS.has(part))) return { role: 'team', path }
  return { role: 'starter', path }
}

function skipped(path: string): boolean {
  const parts = path.split('/')
  return (
    parts.some((part) => IGNORED_SEGMENTS.has(part)) || IGNORED_FILES.has((parts.at(-1) ?? '').toLowerCase())
  )
}

function wrapperOf(names: string[]): string {
  const first = names[0]?.split('/')[0]
  if (!first || names.some((name) => !name.includes('/'))) return ''
  return names.every((name) => name.startsWith(`${first}/`)) ? `${first}/` : ''
}

async function textOf(entry: ZipEntry): Promise<string | null> {
  if (entry.size > MAX_FILE_SIZE) throw new ChallengeZipError('file_too_large', [entry.name])
  const data = await entry.read()
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data).replace(/^﻿/, '')
  } catch {
    return null
  }
}

function defaultChecks(runtime: 'node' | 'python') {
  return [
    {
      name: 'Testes escondidos',
      command: runtime === 'python' ? `python3 -m pytest -q ${HIDDEN_DIR}` : `node --test ${HIDDEN_DIR}/`,
    },
  ]
}

export async function readChallengeZip(bytes: Uint8Array, inflate: Inflate): Promise<ImportedChallenge> {
  if (bytes.byteLength > CHALLENGE_ZIP_BYTES) throw new ChallengeZipError('too_large')
  let entries: ZipEntry[]
  try {
    entries = readZip(bytes, inflate).filter((entry) => !entry.directory)
  } catch (error) {
    if (error instanceof ZipError) throw new ChallengeZipError(error.code, error.files)
    throw error
  }
  if (entries.length > MAX_ENTRIES) throw new ChallengeZipError('too_many_files')
  const kept = entries.filter((entry) => !skipped(entry.name))
  if (kept.reduce((total, entry) => total + entry.size, 0) > MAX_CONTENT_BYTES)
    throw new ChallengeZipError('too_large')
  const prefix = wrapperOf(kept.map((entry) => entry.name))
  const ignored = entries.filter((entry) => skipped(entry.name)).map((entry) => entry.name)
  const files: Record<Role, { path: string; content: string }[]> = {
    manifest: [],
    brief: [],
    rubric: [],
    hidden: [],
    reference: [],
    team: [],
    starter: [],
  }
  for (const entry of kept) {
    const name = entry.name.slice(prefix.length)
    const { role, path } = classify(name)
    if (role === 'team') {
      ignored.push(name)
      continue
    }
    const content = await textOf(entry)
    if (content === null) {
      ignored.push(name)
      continue
    }
    files[role].push({ path, content })
  }
  let manifest: z.infer<typeof manifestSchema> | null = null
  if (files.manifest[0]) {
    try {
      manifest = manifestSchema.parse(JSON.parse(files.manifest[0].content))
    } catch {
      throw new ChallengeZipError('bad_manifest', [files.manifest[0].path])
    }
  }
  const brief = files.brief[0]
  if (!brief) throw new ChallengeZipError('missing_brief')
  if (!files.starter.length) throw new ChallengeZipError('no_starter')
  if (!files.hidden.length && !manifest?.checks) throw new ChallengeZipError('no_hidden_checks')
  const runtime =
    manifest?.runtime ??
    ([...files.starter, ...files.hidden].some(
      (file) => file.path.endsWith('.py') || file.path === 'requirements.txt',
    )
      ? 'python'
      : 'node')
  const title =
    manifest?.title ??
    brief.content
      .match(/^#\s+(.+)$/m)?.[1]
      ?.trim()
      .slice(0, 200) ??
    brief.path.replace(/\.md$/i, '')
  const parsed = challengeInputSchema.safeParse({
    title,
    brief: brief.content,
    starterFiles: [...files.starter, brief],
    setupCommand: manifest?.setup ?? null,
    visibleCommand: manifest?.test ?? null,
    hiddenFiles: files.hidden,
    checks: manifest?.checks ?? defaultChecks(runtime),
    rubric: files.rubric[0]?.content.trim() || DEFAULT_RUBRIC,
    ...(manifest?.model ? { model: manifest.model } : {}),
    durationMinutes: manifest?.minutes ?? 60,
    ...(manifest?.budgetUsd ? { budgetUsd: manifest.budgetUsd } : {}),
    traps: manifest?.traps ?? [],
    area: manifest?.area ?? null,
    level: manifest?.level ?? null,
    kind: manifest?.kind ?? 'code',
  })
  if (!parsed.success) {
    throw new ChallengeZipError(
      'invalid',
      parsed.error.issues.slice(0, 5).map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    )
  }
  const reference = filesSchema.safeParse(files.reference.filter((file) => file.path))
  if (!reference.success) throw new ChallengeZipError('invalid', ['reference'])
  return { input: parsed.data, referenceFiles: reference.data, ignored }
}
