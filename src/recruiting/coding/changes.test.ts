import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type ChangePaths, changesOutside, endCommand, NO_CHANGES_TEXT, startCommand } from './changes.js'

const starter = [
  { path: 'orders.py', content: 'def total(orders):\n    return 0\n' },
  { path: 'README.md', content: 'Fix the total\n' },
]

describe('the changes of an attempt', () => {
  let root: string
  let paths: ChangePaths

  const run = (command: string) => {
    const done = spawnSync('bash', ['-c', command], { cwd: paths.workspace, encoding: 'utf8' })
    if (done.status !== 0) throw new Error(done.stderr)
    return done.stdout
  }
  const put = (path: string, content: string) => {
    const full = join(paths.workspace, path)
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, content)
  }
  const deliver = (files: { path: string; content: string }[]) => {
    rmSync(paths.workspace, { recursive: true, force: true })
    mkdirSync(paths.workspace)
    for (const file of files) put(file.path, file.content)
  }

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'changes-'))
    paths = { workspace: join(root, 'work'), repository: join(root, 'repo.git'), copy: join(root, 'copy') }
    deliver(starter)
    run(startCommand(starter, paths))
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('compare the delivered files with the starter files', () => {
    deliver([{ path: 'orders.py', content: 'def total(orders):\n    return sum(orders)\n' }])
    put('new.py', 'print(1)\n')
    const changes = run(endCommand(paths))
    expect(changes).toContain('-    return 0')
    expect(changes).toContain('+    return sum(orders)')
    expect(changes).toContain('+print(1)')
    expect(changes).toContain('-Fix the total')
    expect(changes).toContain('3 files changed')
  })

  it('are empty when nothing changed', () => {
    deliver(starter)
    expect(run(endCommand(paths)).trim()).toBe('')
  })

  it('do not use the repository, the settings or the attributes that came with the files', () => {
    const mark = join(root, 'mark')
    deliver([{ path: 'orders.py', content: 'changed = True\n' }, starter[1] as (typeof starter)[number]])
    execFileSync('git', ['init', '-q'], { cwd: paths.workspace })
    for (const key of ['core.fsmonitor', 'diff.external', 'filter.x.clean', 'diff.x.textconv'])
      execFileSync('git', ['config', key, `touch ${mark}; false`], { cwd: paths.workspace })
    put('.gitattributes', '*.py -diff filter=x diff=x\n')
    put('lib/.git/config', `[core]\n\tfsmonitor = touch ${mark}\n`)
    put('lib/inner.py', 'inner = 1\n')
    const changes = run(endCommand(paths))
    expect(changes).toContain('+changed = True')
    expect(changes).toContain('+inner = 1')
    expect(changes).not.toContain('fsmonitor')
    expect(changes).not.toContain('Binary files')
    expect(spawnSync('test', ['-e', mark]).status).toBe(1)
  })

  it('name what the delivered files ask to ignore and leave out what the setup creates', () => {
    deliver(starter)
    put('.gitignore', 'secret.py\n')
    put('secret.py', 'x = 1\n')
    put('package-lock.json', '{}\n')
    put('node_modules/a/index.js', 'a\n')
    const changes = run(endCommand(paths))
    expect(changes).toContain(' ignored: secret.py')
    expect(changes).not.toMatch(/package-lock|node_modules/)
  })

  it('show a link as a link, never what it points to', () => {
    const outside = join(root, 'outside.txt')
    writeFileSync(outside, 'outside content\n')
    deliver(starter)
    symlinkSync(outside, join(paths.workspace, 'link'))
    const changes = run(endCommand(paths))
    expect(changes).toContain('new file mode 120000')
    expect(changes).not.toContain('outside content')
  })

  it('show a lock file that belongs to the starter files', () => {
    const own = [...starter, { path: 'yarn.lock', content: 'a\n' }]
    deliver(own)
    run(startCommand(own, paths))
    put('yarn.lock', 'b\n')
    expect(run(endCommand(paths))).toContain('+b')
  })
})

describe('the machine that computes the changes', () => {
  const machine = (codes: number[]) => {
    const steps: string[] = []
    return {
      steps,
      writeFiles: async (_files: unknown, clear?: boolean) => void steps.push(`write ${clear}`),
      exec: async () => {
        steps.push('exec')
        return { exitCode: codes.shift() ?? 0, output: 'the diff', timedOut: false }
      },
    }
  }

  it('starts from the starter files, before the delivered files arrive', async () => {
    const clean = machine([])
    expect(await changesOutside(clean, starter, async () => void clean.steps.push('deliver'))).toBe(
      'the diff',
    )
    expect(clean.steps).toEqual(['write true', 'exec', 'deliver', 'exec'])
  })

  it.each([[[1]], [[0, 1]]])('still delivers the files when it fails with %j', async (codes) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const clean = machine(codes)
    expect(await changesOutside(clean, starter, async () => void clean.steps.push('deliver'))).toBe(
      NO_CHANGES_TEXT,
    )
    expect(clean.steps).toContain('deliver')
    error.mockRestore()
  })
})
