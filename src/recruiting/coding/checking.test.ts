import { describe, expect, it } from 'vitest'
import { canPublish } from './challenge.js'
import { briefLeaks, ChallengeChecker, type CheckerDeps, looseFiles } from './checking.js'
import type { SandboxDriver } from './sandbox.js'

const file = (path: string) => ({ path, content: '' })

describe('challenge answer checks', () => {
  it('finds files named like an answer among what the candidate receives', () => {
    const paths = [
      'src/solution.py',
      'gabarito.md',
      'hidden_tests.py',
      'src/resolution.ts',
      'answers/readme.md',
    ]
    expect(looseFiles(paths.map(file))).toEqual(['src/solution.py', 'gabarito.md', 'hidden_tests.py'])
  })

  it('finds team files named in the brief, unless the candidate has one with the same name', () => {
    const challenge = {
      brief: 'Rode test_stock.py e veja orders.py.',
      starterFiles: [file('orders.py')],
      hiddenFiles: [file('.colmeia-checks/test_stock.py')],
      referenceFiles: [file('orders.py')],
    }
    expect(briefLeaks(challenge)).toEqual(['test_stock.py'])
  })

  it('checks a challenge with packages only, even when a person has the internet', async () => {
    const started: Parameters<SandboxDriver['start']>[0][] = []
    const deps = {
      store: {
        challenge: async () => ({ id: 'c1', status: 'draft' }),
        startChallengeCheck: async () => true,
      },
      sandbox: {
        start: async (input: (typeof started)[number]) => {
          started.push(input)
          return 'arn:1'
        },
      },
      network: {
        proxyUrl: 'http://packages:3128',
        gatewayUrl: 'http://app:3128',
        internetProxyUrl: 'http://exit:3128',
      },
      agentSecret: 'a'.repeat(32),
    } as unknown as CheckerDeps
    await new ChallengeChecker(deps).start('c1')
    expect(started).toHaveLength(1)
    expect(started[0]?.internet).toBeFalsy()
    expect(started[0]?.env.HTTPS_PROXY).toBe('http://packages:3128')
    expect(JSON.stringify(started)).not.toContain('exit')
  })

  it('publishes with a warning but not with a failure', () => {
    const item = (key: Parameters<typeof canPublish>[0][number]['key'], ok: boolean) => ({
      key,
      ok,
      detail: '',
    })
    expect(canPublish([item('starter_fails', true), item('no_loose_answers', false)])).toBe(true)
    expect(canPublish([item('starter_fails', false), item('no_loose_answers', true)])).toBe(false)
    expect(canPublish([])).toBe(false)
  })
})
