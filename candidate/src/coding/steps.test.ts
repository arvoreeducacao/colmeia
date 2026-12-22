import { describe, expect, it } from 'vitest'
import {
  firstOpenStep,
  neighbor,
  nextUnread,
  type PrepFacts,
  prepPercent,
  prepSteps,
  urlOfView,
  viewFromUrl,
} from './steps.js'

const facts = (over: Partial<PrepFacts> = {}): PrepFacts => ({
  sections: ['Before', 'Claude Code'],
  read: [],
  marks: [],
  canBring: true,
  brought: 0,
  practice: { used: false },
  ...over,
})

describe('interview preparation', () => {
  it('shows only the steps the team offers', () => {
    expect(prepSteps(facts()).map((step) => step.id)).toEqual([
      'welcome',
      'read',
      'setup',
      'practice',
      'ready',
    ])
    expect(
      prepSteps(facts({ sections: [], canBring: false, practice: null })).map((step) => step.id),
    ).toEqual(['welcome', 'ready'])
  })

  it('counts each reading and accepts a skipped step', () => {
    const steps = prepSteps(facts({ read: ['Before', 'Old title'], marks: ['welcome', 'setup_skipped'] }))
    expect(steps.map((step) => step.status)).toEqual(['done', 'partial', 'skipped', 'todo', 'todo'])
    expect(prepPercent(steps)).toBe(60)
    expect(firstOpenStep(steps)).toBe('read')
  })

  it('is ready when everything was done or skipped', () => {
    const steps = prepSteps(
      facts({
        read: ['Before', 'Claude Code'],
        marks: ['welcome', 'practice_skipped'],
        brought: 2,
      }),
    )
    expect(steps.at(-1)?.status).toBe('done')
    expect(prepPercent(steps)).toBe(100)
    expect(firstOpenStep(steps)).toBe('ready')
  })

  it('walks through the steps and goes back to a reading left behind', () => {
    const steps = prepSteps(facts())
    expect(neighbor(steps, 'read', 1)).toBe('setup')
    expect(neighbor(steps, 'welcome', -1)).toBeNull()
    expect(nextUnread(['a', 'b', 'c'], ['b'], 'c')).toBe('a')
    expect(nextUnread(['a', 'b'], ['a', 'b'], 'a')).toBeNull()
  })

  it('keeps the place in the address', () => {
    const base = new URL('https://example.com/public/trial/c_token')
    const read = urlOfView(base, { page: 'prep', step: 'read', section: 1 })
    expect(read.search).toBe('?step=read&section=2')
    expect(viewFromUrl(read)).toEqual({ page: 'prep', step: 'read', section: 1 })
    expect(viewFromUrl(new URL('?step=other', base))).toEqual({ page: 'prep', step: null, section: 0 })
    expect(urlOfView(read, { page: 'interview', step: null, section: 0 }).search).toBe('')
  })
})
