import { describe, expect, it } from 'vitest'
import { RecentReads } from './recent-reads.js'

const ref = (scope: string) => ({
  subject: { kind: 'candidate' as const, id: 'c1' },
  field: 'message',
  tier: 'personal' as const,
  scope,
})

describe('recent reads', () => {
  it('counts the same reader, purpose and message once inside the window', () => {
    let now = 0
    const recent = new RecentReads(1000, () => now)
    const reader = { personId: 'p1', purpose: 'conversations_inbox' }
    expect(recent.firstTime(reader, ref('m1'))).toBe(true)
    expect(recent.firstTime(reader, ref('m1'))).toBe(false)
    expect(recent.firstTime(reader, ref('m2'))).toBe(true)
    expect(recent.firstTime({ personId: 'p2', purpose: 'conversations_inbox' }, ref('m1'))).toBe(true)
    expect(recent.firstTime({ personId: 'p1', purpose: 'application_page' }, ref('m1'))).toBe(true)
    now = 1000
    expect(recent.firstTime(reader, ref('m1'))).toBe(true)
  })
})
