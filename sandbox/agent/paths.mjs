import { lstat, realpath } from 'node:fs/promises'
import path from 'node:path'

export const SKIPPED_DIRS = new Set([
  'node_modules',
  '.git',
  '.venv',
  'venv',
  '__pycache__',
  '.pytest_cache',
  '.cache',
  '.next',
])

export class OutsideError extends Error {}

export function cleanRelative(input) {
  if (typeof input !== 'string' || input.length === 0 || input.length > 1024 || input.includes('\0')) {
    throw new OutsideError('invalid path')
  }
  const normalized = path.posix.normalize(input.replaceAll('\\', '/'))
  if (path.posix.isAbsolute(normalized) || normalized === '..' || normalized.startsWith('../')) {
    throw new OutsideError('path leaves the workspace')
  }
  if (normalized === '.' || normalized === '') throw new OutsideError('invalid path')
  return normalized
}

async function nearestExisting(target) {
  let current = target
  while (true) {
    try {
      await lstat(current)
      return current
    } catch {
      const parent = path.dirname(current)
      if (parent === current) return current
      current = parent
    }
  }
}

export async function resolveInside(root, input) {
  const relative = cleanRelative(input)
  const realRoot = await realpath(root)
  const target = path.join(realRoot, relative)
  const existing = await nearestExisting(target)
  const real = await realpath(existing)
  if (real !== realRoot && !real.startsWith(`${realRoot}${path.sep}`))
    throw new OutsideError('path leaves the workspace')
  return target
}
