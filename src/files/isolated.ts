import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { PageBundle } from '../careers/pages/bundle.js'
import type { ImportedChallenge } from '../recruiting/coding/challenge-zip.js'
import type { SkillZip } from '../recruiting/coding/setup.js'
import type { RawTab } from '../time/vacation-import/source.js'

export type ReadFiles = {
  docx: string | null
  page: PageBundle
  challenge: ImportedChallenge
  skills: SkillZip
  workbook: RawTab[]
}

export type FileKind = keyof ReadFiles

export class FileUnreadable extends Error {
  constructor(
    readonly code: string | null = null,
    readonly files: string[] = [],
  ) {
    super(`the file could not be read${code ? `: ${code}` : ''}`)
  }
}

export class FileReaderBusy extends Error {
  constructor() {
    super('too many files wait to be read')
  }
}

const loader = pathToFileURL(createRequire(import.meta.url).resolve('tsx')).href
const program = fileURLToPath(new URL('./read-file.ts', import.meta.url))
const root = fileURLToPath(new URL('../..', import.meta.url))

const TIMEOUT_MS = 20_000
const HEAP_MB = 128
const MAX_ANSWER_BYTES = 64 * 1024 * 1024
const MAX_WAITING = 12

type Limits = { program?: string; timeoutMs?: number }

function run(kind: FileKind, bytes: Uint8Array, limits: Limits): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [`--max-old-space-size=${HEAP_MB}`, '--import', loader, limits.program ?? program, kind],
      { cwd: root, env: {}, stdio: ['pipe', 'pipe', 'ignore'] },
    )
    const timer = setTimeout(() => child.kill('SIGKILL'), limits.timeoutMs ?? TIMEOUT_MS)
    const chunks: Buffer[] = []
    let size = 0
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_ANSWER_BYTES) child.kill('SIGKILL')
      else chunks.push(chunk)
    })
    child.stdin.on('error', () => {})
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (exitCode) => {
      clearTimeout(timer)
      if (exitCode === 0) resolve(Buffer.concat(chunks).toString('utf8'))
      else reject(new FileUnreadable())
    })
    child.stdin.end(bytes)
  })
}

let last: Promise<unknown> = Promise.resolve()
let waiting = 0

export async function readIsolated<Kind extends FileKind>(
  kind: Kind,
  bytes: Uint8Array,
  limits: Limits = {},
): Promise<ReadFiles[Kind]> {
  if (waiting >= MAX_WAITING) throw new FileReaderBusy()
  waiting++
  const turn = last.then(() => run(kind, bytes, limits))
  last = turn.catch(() => {})
  try {
    const answer = JSON.parse(await turn) as {
      value?: ReadFiles[Kind]
      failure?: { code: string | null; files: string[] }
    }
    if (answer.failure) throw new FileUnreadable(answer.failure.code, answer.failure.files)
    return answer.value as ReadFiles[Kind]
  } finally {
    waiting--
  }
}
