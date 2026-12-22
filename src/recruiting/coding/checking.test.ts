import { describe, expect, it } from 'vitest'
import { canPublish } from './challenge.js'
import { briefLeaks, looseFiles } from './checking.js'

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
