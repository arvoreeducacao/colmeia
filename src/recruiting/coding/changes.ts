import type { AgentClient, SandboxFile } from './agent.js'

export const IGNORED = [
  'node_modules/',
  '.venv/',
  'venv/',
  '__pycache__/',
  '.pytest_cache/',
  '.next/',
  '.cache/',
  'dist/',
]
const LOCK_FILES = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'poetry.lock', 'uv.lock']
export const NO_CHANGES_TEXT = '(the changes could not be computed)'

const TIMEOUT_MS = 120_000
const MAX_IGNORED_NAMES = 50

export type ChangePaths = { workspace: string; repository: string; copy: string }

const sandboxPaths: ChangePaths = {
  workspace: '/workspace',
  repository: '/tmp/colmeia-changes.git',
  copy: '/tmp/colmeia-changes',
}

const lines = (entries: string[]) => entries.map((entry) => `'${entry}'`).join(' ')

const gitOf = ({ repository, copy }: ChangePaths) =>
  [
    '/usr/bin/env -i GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_ATTR_NOSYSTEM=1',
    `GIT_DIR='${repository}' GIT_WORK_TREE='${copy}' /usr/bin/git`,
    '-c core.hooksPath=/dev/null -c core.fsmonitor=false -c core.quotePath=false',
    '-c user.name=Colmeia -c user.email=colmeia@sandbox.invalid',
  ].join(' ')

const copyOf = ({ workspace, copy }: ChangePaths) => {
  const excluded = ['.git', ...IGNORED.map((entry) => entry.replace(/\/$/, ''))]
    .map((entry) => `--exclude='${entry}'`)
    .join(' ')
  return [
    `rm -rf '${copy}'`,
    `mkdir -p '${copy}'`,
    `chmod -R u+rwX '${workspace}'`,
    `tar -C '${workspace}' ${excluded} -cf - . | tar -C '${copy}' -xf -`,
    `cd '${copy}'`,
  ].join(' && ')
}

export function startCommand(starter: SandboxFile[], paths: ChangePaths = sandboxPaths): string {
  const git = gitOf(paths)
  const known = new Set(starter.map((file) => file.path))
  const hidden = [...IGNORED, ...LOCK_FILES.filter((file) => !known.has(file)).map((file) => `/${file}`)]
  return [
    'set -o pipefail',
    `rm -rf '${paths.repository}'`,
    copyOf(paths),
    `${git} init -q`,
    `mkdir -p '${paths.repository}/info'`,
    `printf '%s\\n' ${lines(hidden)} > '${paths.repository}/info/exclude'`,
    `echo '* !diff !text !eol !filter !ident !working-tree-encoding' > '${paths.repository}/info/attributes'`,
    `${git} add -A`,
    `${git} commit -q --allow-empty -m start`,
  ].join(' && ')
}

export function endCommand(paths: ChangePaths = sandboxPaths): string {
  const git = gitOf(paths)
  const diff = `${git} diff --cached --no-ext-diff --no-textconv --no-color`
  const ignored = `${git} ls-files --others --ignored --exclude-per-directory=.gitignore --directory`
  return [
    'set -o pipefail',
    copyOf(paths),
    `${git} add -A`,
    `${diff} --stat HEAD`,
    `{ ${ignored} | head -n ${MAX_IGNORED_NAMES} | sed 's/^/ ignored: /' || true; }`,
    'echo',
    `${diff} HEAD`,
  ].join(' && ')
}

export async function changesOutside(
  clean: Pick<AgentClient, 'writeFiles' | 'exec'>,
  starter: SandboxFile[],
  deliver: () => Promise<void>,
): Promise<string> {
  await clean.writeFiles(starter, true)
  const start = await clean.exec(startCommand(starter), TIMEOUT_MS)
  await deliver()
  if (start.exitCode !== 0) {
    console.error('coding changes failed', 'start', start.exitCode)
    return NO_CHANGES_TEXT
  }
  const end = await clean.exec(endCommand(), TIMEOUT_MS)
  if (end.exitCode === 0) return end.output
  console.error('coding changes failed', 'end', end.exitCode)
  return NO_CHANGES_TEXT
}
