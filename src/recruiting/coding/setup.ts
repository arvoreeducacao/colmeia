import { z } from 'zod'
import { type Inflate, readZip, type ZipEntry, ZipError } from '../../careers/pages/zip.js'
import {
  MCP_LIMITS,
  type McpServer,
  type McpServerView,
  mcpServerSchema,
  mcpServerView,
} from './mcp-servers.js'
import { SetupError } from './setup-errors.js'

export { SetupError, type SetupErrorCode, setupErrorCodes } from './setup-errors.js'

export const SETUP_LIMITS = {
  totalBytes: 2 * 1024 * 1024,
  zipBytes: 10 * 1024 * 1024,
  zipEntries: 5_000,
  files: 50,
  fileBytes: 512 * 1024,
  skills: 20,
  claudeMdBytes: 256 * 1024,
  depth: 8,
} as const

export const skillNameSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/)

export type SkillFile = { path: string; content: string }
export type Skill = { name: string; files: SkillFile[] }
export type CandidateSetup = { skills: Skill[]; claudeMd: string | null; mcpServers: McpServer[] }

export type InstallableSetup = Omit<CandidateSetup, 'mcpServers'> & { mcpServers: InstalledMcpServer[] }

export const setupSchema = z.object({
  skills: z.array(
    z.object({ name: skillNameSchema, files: z.array(z.object({ path: z.string(), content: z.string() })) }),
  ),
  claudeMd: z.string().nullable(),
  mcpServers: z.array(mcpServerSchema).default([]),
})

export const bringSchema = z.object({
  skills: z.boolean().default(true),
  claudeMd: z.boolean().default(true),
  mcpServers: z.boolean().default(true),
})
export type BringPolicy = z.infer<typeof bringSchema>

export const setupInstallSchema = z.object({
  at: z.iso.datetime(),
  skills: z.array(z.string()),
  claudeMd: z.boolean(),
  mcpServers: z.array(z.string()).default([]),
  failed: z.boolean(),
})
export type SetupInstall = z.infer<typeof setupInstallSchema>

export type SkipReason = 'hidden' | 'binary' | 'too_large' | 'outside'
export type Skipped = { path: string; reason: SkipReason }

export type SetupView = {
  skills: { name: string; description: string | null; files: { path: string; size: number }[] }[]
  claudeMd: string | null
  mcpServers: McpServerView[]
}

export const EMPTY_SETUP: CandidateSetup = { skills: [], claudeMd: null, mcpServers: [] }

const SKILL_FILE = 'SKILL.md'
const SEGMENT = /^[\p{L}\p{N}_([@+][\p{L}\p{M}\p{N}._ ()[\]@+,'&~=-]{0,127}$/u
const SKIPPED_FOLDERS = new Set(['node_modules', '__pycache__'])
const SYSTEM_FILES = new Set(['.DS_Store', 'Thumbs.db'])

const bytesOf = (text: string) => Buffer.byteLength(text, 'utf8')
const printable = (text: string) => text.replace(/\p{Cc}/gu, '?').slice(0, 120)

export function skillNameFrom(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 64)
    .replace(/^-|-$/g, '')
}

const frontmatterOf = (text: string) => /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? ''

function frontmatterField(text: string, field: 'name' | 'description'): string | null {
  const line = new RegExp(`^${field}:[ \\t]*(.+)$`, 'm').exec(frontmatterOf(text))?.[1]?.trim()
  return line?.replace(/^(["'])(.*)\1$/, '$2').trim() || null
}

function cleanPath(raw: string): string {
  const parts = raw
    .normalize('NFC')
    .split('/')
    .filter((part) => part !== '')
  if (!parts.length || parts.length > SETUP_LIMITS.depth || !parts.every((part) => SEGMENT.test(part)))
    throw new SetupError('file_bad_name', printable(raw))
  return parts.join('/')
}

function textOf(data: Uint8Array): string | null {
  if (data.includes(0)) return null
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    return null
  }
}

function checkSkill(name: string, files: SkillFile[]): Skill {
  if (!skillNameSchema.safeParse(name).success) throw new SetupError('skill_bad_name', printable(name))
  if (!files.find((file) => file.path === SKILL_FILE)?.content.trim())
    throw new SetupError('skill_empty', name)
  return {
    name,
    files: files.toSorted(
      (a, b) => Number(b.path === SKILL_FILE) - Number(a.path === SKILL_FILE) || a.path.localeCompare(b.path),
    ),
  }
}

export function pastedSkill(content: string, name: string | null): Skill {
  if (!content.trim()) throw new SetupError('skill_empty')
  if (content.includes('\0')) throw new SetupError('file_not_text', SKILL_FILE)
  if (bytesOf(content) > SETUP_LIMITS.fileBytes) throw new SetupError('file_too_large', SKILL_FILE)
  const chosen = skillNameFrom(name?.trim() || frontmatterField(content, 'name') || '')
  if (!chosen) throw new SetupError('skill_no_name')
  return checkSkill(chosen, [{ path: SKILL_FILE, content }])
}

export function checkClaudeMd(content: string): string | null {
  if (content.includes('\0')) throw new SetupError('file_not_text', 'CLAUDE.md')
  if (bytesOf(content) > SETUP_LIMITS.claudeMdBytes) throw new SetupError('claude_md_too_large')
  return content.trim() ? content : null
}

export function checkSetup(setup: CandidateSetup): CandidateSetup {
  if (setup.skills.length > SETUP_LIMITS.skills) throw new SetupError('too_many_skills')
  if (setup.mcpServers.length > MCP_LIMITS.servers) throw new SetupError('too_many_mcp')
  const files = setup.skills.flatMap((skill) => skill.files)
  if (files.length + (setup.claudeMd ? 1 : 0) > SETUP_LIMITS.files) throw new SetupError('too_many_files')
  const bytes =
    files.reduce((sum, file) => sum + bytesOf(file.path) + bytesOf(file.content), 0) +
    bytesOf(setup.claudeMd ?? '')
  if (bytes > SETUP_LIMITS.totalBytes) throw new SetupError('setup_too_large')
  return setup
}

export const withSkills = (setup: CandidateSetup, added: Skill[]): CandidateSetup => {
  const names = new Set(added.map((skill) => skill.name))
  return checkSetup({
    ...setup,
    skills: [...setup.skills.filter((skill) => !names.has(skill.name)), ...added],
  })
}

export const withMcpServers = (setup: CandidateSetup, added: McpServer[]): CandidateSetup => {
  const names = new Set(added.map((server) => server.name))
  return checkSetup({
    ...setup,
    mcpServers: [...setup.mcpServers.filter((server) => !names.has(server.name)), ...added],
  })
}

export const allowedSetup = (setup: CandidateSetup, bring: BringPolicy): CandidateSetup => ({
  skills: bring.skills ? setup.skills : [],
  claudeMd: bring.claudeMd ? setup.claudeMd : null,
  mcpServers: bring.mcpServers ? setup.mcpServers : [],
})

export const isEmptySetup = (setup: InstallableSetup) =>
  !setup.skills.length && !setup.claudeMd && !setup.mcpServers.length

export const setupView = (setup: CandidateSetup): SetupView => ({
  skills: setup.skills.map((skill) => ({
    name: skill.name,
    description:
      frontmatterField(
        skill.files.find((file) => file.path === SKILL_FILE)?.content ?? '',
        'description',
      )?.slice(0, 280) ?? null,
    files: skill.files.map((file) => ({ path: file.path, size: bytesOf(file.content) })),
  })),
  claudeMd: setup.claudeMd,
  mcpServers: setup.mcpServers.map(mcpServerView),
})

function hiddenPart(path: string): string | null {
  const parts = path.split('/')
  const at = parts.findIndex((part) => part.startsWith('.') || SKIPPED_FOLDERS.has(part))
  if (at < 0) return null
  return at === parts.length - 1 ? path : `${parts.slice(0, at + 1).join('/')}/`
}

const isSystemFile = (path: string) =>
  path.startsWith('__MACOSX/') || SYSTEM_FILES.has(path.split('/').at(-1) ?? '')

const isSkillFile = (path: string) => path === SKILL_FILE || path.endsWith(`/${SKILL_FILE}`)

function entriesOf(bytes: Uint8Array, inflate: Inflate): ZipEntry[] {
  try {
    return readZip(bytes, inflate)
  } catch (error) {
    if (!(error instanceof ZipError)) throw error
    const code =
      error.code === 'encrypted'
        ? 'zip_encrypted'
        : error.code === 'unsafe_path'
          ? 'zip_unsafe'
          : 'zip_invalid'
    throw new SetupError(code, error.files[0] ? printable(error.files[0]) : null)
  }
}

export type SkillZip = { skills: Skill[]; skipped: Skipped[]; unnamed: boolean }

export function nameFromArchive({ skills, unnamed }: SkillZip, archiveName: string): Skill[] {
  const name = skillNameFrom(archiveName.replace(/\.zip$/i, ''))
  return unnamed && name ? skills.map((skill) => ({ ...skill, name })) : skills
}

export async function readSkillZip(bytes: Uint8Array, inflate: Inflate): Promise<SkillZip> {
  if (bytes.byteLength > SETUP_LIMITS.zipBytes) throw new SetupError('zip_too_large')
  const entries = entriesOf(bytes, inflate)
  if (entries.length > SETUP_LIMITS.zipEntries) throw new SetupError('zip_too_many')
  const files: SkillFile[] = []
  const skipped = new Map<string, SkipReason>()
  let unpacked = 0
  for (const entry of entries) {
    if (entry.directory || isSystemFile(entry.name)) continue
    const hidden = hiddenPart(entry.name)
    if (hidden) {
      skipped.set(hidden, 'hidden')
      continue
    }
    const path = cleanPath(entry.name)
    if (entry.size > SETUP_LIMITS.fileBytes) {
      if (isSkillFile(path)) throw new SetupError('file_too_large', path)
      skipped.set(path, 'too_large')
      continue
    }
    unpacked += entry.size
    if (unpacked > SETUP_LIMITS.totalBytes) throw new SetupError('setup_too_large')
    const data = await entry.read().catch(() => {
      throw new SetupError('zip_invalid', path)
    })
    const content = textOf(data)
    if (content === null) {
      if (isSkillFile(path)) throw new SetupError('file_not_text', path)
      skipped.set(path, 'binary')
      continue
    }
    files.push({ path, content })
    if (files.length > SETUP_LIMITS.files) throw new SetupError('too_many_files')
  }
  const roots = files
    .filter((file) => isSkillFile(file.path))
    .map((file) => file.path.slice(0, -SKILL_FILE.length))
  if (!roots.length) throw new SetupError('zip_no_skill')
  const nested = roots.find((root) => roots.some((other) => other !== root && root.startsWith(other)))
  if (nested) throw new SetupError('zip_nested_skill', nested.slice(0, -1))
  let unnamed = false
  const skills = roots.map((root) => {
    const own = files
      .filter((file) => file.path.startsWith(root))
      .map((file) => ({ path: file.path.slice(root.length), content: file.content }))
    const main = own.find((file) => file.path === SKILL_FILE)?.content ?? ''
    const source = root.split('/').at(-2) ?? frontmatterField(main, 'name')
    if (!source) unnamed = true
    return checkSkill(source ? skillNameFrom(source) : 'skill', own)
  })
  const repeated = skills.find((skill, at) => skills.findIndex((other) => other.name === skill.name) !== at)
  if (repeated) throw new SetupError('zip_same_name', repeated.name)
  for (const file of files)
    if (!roots.some((root) => file.path.startsWith(root))) skipped.set(file.path, 'outside')
  return { skills, skipped: [...skipped].map(([path, reason]) => ({ path, reason })), unnamed }
}
