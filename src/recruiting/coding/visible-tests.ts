import type { Challenge } from './challenge.js'

export type TestCounts = { passed: number; total: number }

const TEST_FILE =
  /(^|\/)(test|tests|__tests__|spec|testes)(\/|$)|\.(test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$/i

export function visibleCommandOf(
  challenge: Pick<Challenge, 'visibleCommand' | 'starterFiles'>,
): string | null {
  if (challenge.visibleCommand) return challenge.visibleCommand
  const paths = challenge.starterFiles.map((file) => file.path)
  const manifest = challenge.starterFiles.find((file) => file.path === 'package.json')
  if (manifest && hasTestScript(manifest.content)) return 'npm test --silent'
  if (!paths.some((path) => TEST_FILE.test(path))) return null
  return paths.some((path) => path.endsWith('.py')) ? 'python3 -m pytest -q -rA' : 'node --test'
}

function hasTestScript(content: string): boolean {
  try {
    const parsed = JSON.parse(content) as { scripts?: Record<string, unknown> }
    return typeof parsed.scripts?.test === 'string'
  } catch {
    return false
  }
}

export function hiddenCounts(output: string, exitCode: number): TestCounts {
  const counts = testCounts(output, exitCode)
  const agrees = counts.total > 0 && (exitCode === 0) === (counts.passed === counts.total)
  return agrees ? counts : { passed: exitCode === 0 ? 1 : 0, total: 1 }
}

export function sumCounts(checks: { passed: boolean; tests?: TestCounts }[]): TestCounts {
  return checks.reduce(
    (sum, check) => ({
      passed: sum.passed + (check.tests?.passed ?? (check.passed ? 1 : 0)),
      total: sum.total + (check.tests?.total ?? 1),
    }),
    { passed: 0, total: 0 },
  )
}

export function testCounts(output: string, exitCode: number): TestCounts {
  const last = (pattern: RegExp) => [...output.matchAll(pattern)].at(-1)
  const number = (pattern: RegExp) => {
    const match = last(pattern)
    return match ? Number(match[1]) : null
  }
  const nodePassed = number(/(?:^|\n)\s*(?:#|ℹ)\s*pass\s+(\d+)/g)
  const nodeFailed = number(/(?:^|\n)\s*(?:#|ℹ)\s*fail\s+(\d+)/g)
  if (nodePassed !== null || nodeFailed !== null)
    return { passed: nodePassed ?? 0, total: (nodePassed ?? 0) + (nodeFailed ?? 0) }
  const vitest = last(/Tests\s+(?:(\d+) failed\s*\|\s*)?(?:(\d+) passed)?[^\n(]*\((\d+)\)/g)
  if (vitest) return { passed: Number(vitest[2] ?? 0), total: Number(vitest[3]) }
  const jest = last(/Tests:\s+[^\n]*?(\d+) total/g)
  if (jest) return { passed: Number(/(\d+) passed/.exec(jest[0])?.[1] ?? 0), total: Number(jest[1]) }
  const pyPassed = number(/(\d+) passed/g)
  const pyFailed = number(/(\d+) failed/g)
  const pyErrors = number(/(\d+) errors?\b/g)
  if (pyPassed !== null || pyFailed !== null || pyErrors !== null)
    return { passed: pyPassed ?? 0, total: (pyPassed ?? 0) + (pyFailed ?? 0) + (pyErrors ?? 0) }
  return { passed: exitCode === 0 ? 1 : 0, total: 1 }
}
