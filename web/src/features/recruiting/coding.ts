import { interpolate } from '../../i18n/format.js'
import { type ChallengeInput, type CodingAttempt, codingLimits, defaultCodingModel } from './api/schemas.js'
import { messages } from './messages.js'

const errors = messages.challenges.form.errors

export type FileRow = { key: string; path: string; content: string }
export type CheckRow = { key: string; name: string; command: string }

export type ChallengeForm = {
  title: string
  brief: string
  model: string
  durationMinutes: string
  budgetUsd: string
  setupCommand: string
  rubric: string
  starterFiles: FileRow[]
  hiddenFiles: FileRow[]
  checks: CheckRow[]
}

export type ChallengeTextField = Exclude<keyof ChallengeForm, 'starterFiles' | 'hiddenFiles' | 'checks'>
export type ChallengeErrors = Partial<Record<string, string>>

let rowCount = 0
export const rowKey = () => {
  rowCount += 1
  return `row-${rowCount}`
}

export const emptyFile = (): FileRow => ({ key: rowKey(), path: '', content: '' })
export const emptyCheck = (): CheckRow => ({ key: rowKey(), name: '', command: '' })

export function emptyChallengeForm(): ChallengeForm {
  return {
    title: '',
    brief: '',
    model: defaultCodingModel,
    durationMinutes: '90',
    budgetUsd: '5',
    setupCommand: '',
    rubric: '',
    starterFiles: [emptyFile()],
    hiddenFiles: [],
    checks: [emptyCheck()],
  }
}

export const challengeTextLimits = {
  title: codingLimits.text.title,
  brief: codingLimits.text.brief,
  model: codingLimits.text.model,
  setupCommand: codingLimits.text.command,
  rubric: codingLimits.text.rubric,
} as const

const optionalText = new Set<ChallengeTextField>(['setupCommand'])

export const fileErrorKey = (
  group: 'starterFiles' | 'hiddenFiles',
  index: number,
  part: 'path' | 'content',
) => `${group}.${index}.${part}`
export const checkErrorKey = (index: number, part: 'name' | 'command') => `checks.${index}.${part}`

const safePath = (path: string) =>
  !path.startsWith('/') && !path.split('/').includes('..') && !path.includes('\0')

function validateFiles(
  group: 'starterFiles' | 'hiddenFiles',
  rows: readonly FileRow[],
  found: ChallengeErrors,
): { path: string; content: string }[] {
  const files = rows
    .map((row, index) => ({ row, index }))
    .filter(({ row }) => group === 'starterFiles' || row.path.trim() || row.content)
  const seen = new Set<string>()
  for (const { row, index } of files) {
    const path = row.path.trim()
    const key = fileErrorKey(group, index, 'path')
    if (!path) found[key] = errors.required
    else if (path.length > codingLimits.text.path)
      found[key] = interpolate(errors.tooLong, { max: codingLimits.text.path })
    else if (!safePath(path)) found[key] = errors.path
    else if (seen.has(path)) found[key] = errors.duplicatePath
    seen.add(path)
    if (row.content.length > codingLimits.fileChars) {
      found[fileErrorKey(group, index, 'content')] = interpolate(errors.tooLong, {
        max: codingLimits.fileChars,
      })
    }
  }
  if (files.length > codingLimits.files)
    found[group] = interpolate(errors.tooManyFiles, { max: codingLimits.files })
  else if (files.reduce((total, { row }) => total + row.content.length, 0) > codingLimits.totalChars) {
    found[group] = errors.tooLarge
  }
  return files.map(({ row }) => ({ path: row.path.trim(), content: row.content }))
}

export function validateChallenge(
  form: ChallengeForm,
): { input: ChallengeInput; errors?: undefined } | { input?: undefined; errors: ChallengeErrors } {
  const found: ChallengeErrors = {}
  for (const [field, max] of Object.entries(challengeTextLimits) as [
    keyof typeof challengeTextLimits,
    number,
  ][]) {
    const value = form[field].trim()
    if (!value && !optionalText.has(field)) found[field] = errors.required
    else if (value.length > max) found[field] = interpolate(errors.tooLong, { max })
  }
  const minutesText = form.durationMinutes.trim()
  const minutes = Number(minutesText)
  const { minutes: minuteLimits, budget: budgetLimits } = codingLimits
  if (!/^\d+$/.test(minutesText) || minutes < minuteLimits.min || minutes > minuteLimits.max) {
    found.durationMinutes = interpolate(errors.minutes, minuteLimits)
  }
  const budgetText = form.budgetUsd.trim().replace(',', '.')
  const budget = Number(budgetText)
  if (!/^\d+(\.\d{1,2})?$/.test(budgetText) || budget < budgetLimits.min || budget > budgetLimits.max) {
    found.budgetUsd = interpolate(errors.budget, {
      min: budgetLimits.min.toLocaleString('pt-BR'),
      max: budgetLimits.max.toLocaleString('pt-BR'),
    })
  }
  const starterFiles = validateFiles('starterFiles', form.starterFiles, found)
  const hiddenFiles = validateFiles('hiddenFiles', form.hiddenFiles, found)
  form.checks.forEach((check, index) => {
    const name = check.name.trim()
    const command = check.command.trim()
    if (!name) found[checkErrorKey(index, 'name')] = errors.required
    else if (name.length > codingLimits.text.checkName)
      found[checkErrorKey(index, 'name')] = interpolate(errors.tooLong, { max: codingLimits.text.checkName })
    if (!command) found[checkErrorKey(index, 'command')] = errors.required
    else if (command.length > codingLimits.text.command)
      found[checkErrorKey(index, 'command')] = interpolate(errors.tooLong, { max: codingLimits.text.command })
  })
  if (form.checks.length > codingLimits.checks)
    found.checks = interpolate(errors.tooManyChecks, { max: codingLimits.checks })
  if (Object.keys(found).length > 0) return { errors: found }
  return {
    input: {
      title: form.title.trim(),
      brief: form.brief.trim(),
      starterFiles,
      setupCommand: form.setupCommand.trim() || null,
      hiddenFiles,
      checks: form.checks.map((check) => ({ name: check.name.trim(), command: check.command.trim() })),
      rubric: form.rubric.trim(),
      model: form.model.trim(),
      durationMinutes: minutes,
      budgetUsd: budget,
    },
  }
}

export type DiffLine = { id: number; kind: 'add' | 'del' | 'ctx' | 'hunk'; text: string }
export type DiffFile = {
  path: string
  change: 'added' | 'removed' | 'changed'
  added: number
  removed: number
  lines: DiffLine[]
}

const fileHeader = /^diff --git a\/(.+?) b\/(.+)$/

export function parseDiff(diff: string | null): DiffFile[] {
  if (!diff) return []
  const files: DiffFile[] = []
  let current: DiffFile | null = null
  let inHunk = false
  for (const line of diff.split('\n')) {
    const header = fileHeader.exec(line)
    if (header) {
      current = { path: header[2] ?? header[1] ?? '', change: 'changed', added: 0, removed: 0, lines: [] }
      files.push(current)
      inHunk = false
      continue
    }
    if (!current) continue
    if (!inHunk) {
      if (line.startsWith('new file')) current.change = 'added'
      else if (line.startsWith('deleted file')) current.change = 'removed'
      if (!line.startsWith('@@')) continue
    }
    if (line.startsWith('@@')) {
      inHunk = true
      current.lines.push({ id: current.lines.length, kind: 'hunk', text: line })
    } else if (line.startsWith('+')) {
      current.added += 1
      current.lines.push({ id: current.lines.length, kind: 'add', text: line.slice(1) })
    } else if (line.startsWith('-')) {
      current.removed += 1
      current.lines.push({ id: current.lines.length, kind: 'del', text: line.slice(1) })
    } else if (!line.startsWith('\\')) {
      current.lines.push({
        id: current.lines.length,
        kind: 'ctx',
        text: line.startsWith(' ') ? line.slice(1) : line,
      })
    }
  }
  for (const file of files) {
    while (file.lines.at(-1)?.kind === 'ctx' && file.lines.at(-1)?.text === '') file.lines.pop()
  }
  return files
}

export type AttemptTab = { id: string; label: string; attempt: CodingAttempt }

export function attemptTabs(attempts: readonly CodingAttempt[]): AttemptTab[] {
  return attempts.map((attempt, index) => ({
    id: attempt.id,
    label: interpolate(messages.coding.tab, { number: index + 1 }),
    attempt,
  }))
}

export function defaultAttemptTab(tabs: readonly AttemptTab[]): string | undefined {
  return (tabs.filter((tab) => tab.attempt.status === 'done').at(-1) ?? tabs.at(-1))?.id
}

export function minutesBetween(from: string, to: string): number {
  return Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 60_000))
}

export function usedMinutes(attempt: CodingAttempt, now: Date): number {
  const end =
    attempt.submittedAt ??
    attempt.finishedAt ??
    (attempt.status === 'running' ? now.toISOString() : attempt.deadlineAt)
  return Math.min(
    minutesBetween(attempt.startedAt, end),
    minutesBetween(attempt.startedAt, attempt.deadlineAt),
  )
}

export function elapsedClock(from: string, at: string): string {
  return secondsClock(Math.max(0, Math.round((Date.parse(at) - Date.parse(from)) / 1000)))
}

export function secondsClock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

const dollars = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'USD' })

export function formatDollars(value: number): string {
  return dollars.format(value).replace(/ /g, ' ')
}

export function codingAttemptsPath(openingId: string, applicationId: string, trialId: string): string {
  return `/openings/${openingId}/applications/${applicationId}/coding/${trialId}`
}
