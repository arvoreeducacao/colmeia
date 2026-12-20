import { describe, expect, it } from 'vitest'
import { RecentReads } from './recent-reads.js'

const ref = (scope: string) => ({
  subject: { kind: 'candidate' as const, id: 'c1' },
  field: 'message',
  tier: 'personal' as const,
  scope,
})

const reader = { personId: 'p1', purpose: 'conversations_inbox' }

const seenOnce = (recent: RecentReads, scope: string, who = reader) => {
  const key = recent.unseen(who, ref(scope))
  if (key) recent.remember([key])
  return key !== null
}

describe('recent reads', () => {
  it('counts the same reader, purpose and message once while the screen keeps refreshing', () => {
    let now = 0
    const recent = new RecentReads(90_000, 100, () => now)
    expect(seenOnce(recent, 'm1')).toBe(true)
    expect(seenOnce(recent, 'm2')).toBe(true)
    expect(seenOnce(recent, 'm1', { personId: 'p2', purpose: 'conversations_inbox' })).toBe(true)
    expect(seenOnce(recent, 'm1', { personId: 'p1', purpose: 'application_page' })).toBe(true)
    for (let tick = 0; tick < 20; tick++) {
      now += 30_000
      expect(seenOnce(recent, 'm1')).toBe(false)
    }
  })

  it('counts a read again when the person comes back after the window', () => {
    let now = 0
    const recent = new RecentReads(90_000, 100, () => now)
    expect(seenOnce(recent, 'm1')).toBe(true)
    now += 89_999
    expect(seenOnce(recent, 'm1')).toBe(false)
    now += 90_000
    expect(seenOnce(recent, 'm1')).toBe(true)
  })

  it('does not count a read as seen until it is remembered', () => {
    const recent = new RecentReads(90_000, 100, () => 0)
    expect(recent.unseen(reader, ref('m1'))).not.toBeNull()
    expect(recent.unseen(reader, ref('m1'))).not.toBeNull()
  })

  it('drops the oldest read when full, so a dropped read is counted again', () => {
    let now = 0
    const recent = new RecentReads(90_000, 3, () => now)
    for (const scope of ['m1', 'm2', 'm3']) {
      now += 1
      expect(seenOnce(recent, scope)).toBe(true)
    }
    now += 1
    expect(seenOnce(recent, 'm1')).toBe(false)
    now += 1
    expect(seenOnce(recent, 'm4')).toBe(true)
    expect(recent.size).toBe(3)
    expect(seenOnce(recent, 'm2')).toBe(true)
    expect(recent.size).toBe(3)
    expect(seenOnce(recent, 'm1')).toBe(false)
  })
})
