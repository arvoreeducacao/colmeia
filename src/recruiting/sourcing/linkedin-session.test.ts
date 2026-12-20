import { describe, expect, it } from 'vitest'
import { confirmedSession, type LinkedInSession, watchedMinutesSince } from './linkedin.js'

const ok = (lastOkAt: string): LinkedInSession => ({
  state: 'ok',
  lastOkAt,
  lastFailedAt: null,
  failingSince: null,
  profile: null,
})

describe('a LinkedIn session reads as connected only with a recent good check', () => {
  it('keeps a good check from an hour ago during the day', () => {
    expect(confirmedSession(ok('2026-12-21T14:00:00Z'), new Date('2026-12-21T15:00:00Z')).state).toBe('ok')
  })

  it('turns a good check older than two hours of the 8h-20h watch into unchecked', () => {
    expect(confirmedSession(ok('2026-12-21T12:30:00Z'), new Date('2026-12-21T15:00:00Z')).state).toBe(
      'unknown',
    )
  })

  it('does not count the night, when the watch does not run', () => {
    expect(confirmedSession(ok('2026-12-21T22:50:00Z'), new Date('2026-12-22T10:00:00Z')).state).toBe('ok')
    expect(confirmedSession(ok('2026-12-21T22:50:00Z'), new Date('2026-12-22T12:30:00Z')).state).toBe('ok')
    expect(confirmedSession(ok('2026-12-21T22:50:00Z'), new Date('2026-12-22T13:30:00Z')).state).toBe(
      'unknown',
    )
  })

  it('treats a good state without a date as unchecked and leaves a fallen one as it is', () => {
    expect(confirmedSession({ ...ok('x'), lastOkAt: null }, new Date('2026-12-21T15:00:00Z')).state).toBe(
      'unknown',
    )
    const down: LinkedInSession = { ...ok('2026-12-21T14:00:00Z'), state: 'down' }
    expect(confirmedSession(down, new Date('2026-12-21T15:00:00Z'))).toEqual(down)
  })

  it('counts only the watched minutes and stops counting once it is past the limit', () => {
    expect(watchedMinutesSince(new Date('2026-12-21T23:00:00Z'), new Date('2026-12-22T11:00:00Z'))).toBe(0)
    expect(
      watchedMinutesSince(new Date('2026-12-01T12:00:00Z'), new Date('2026-12-21T12:00:00Z')),
    ).toBeLessThanOrEqual(130)
  })
})
