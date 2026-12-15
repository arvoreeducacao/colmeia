import { describe, expect, it, vi } from 'vitest'
import { defaultPontoTelBaseUrl, loadTimeConfig } from './config.js'
import { startSyncLoop } from './sync-loop.js'

describe('time configuration', () => {
  it('turns the provider sync off without credentials', () => {
    const config = loadTimeConfig({})
    expect(config).toMatchObject({ timeZone: 'America/Sao_Paulo', syncIntervalMinutes: 15, extraDaysOff: [] })
    expect(config.pontotel).toBeUndefined()
  })

  it('reads credentials, the default base URL and company days off', () => {
    const config = loadTimeConfig({
      PONTOTEL_USERNAME: 'reader',
      PONTOTEL_PASSWORD: 'secret',
      TIME_EXTRA_DAYS_OFF: '2026-12-24, 2026-12-31',
      TIME_CLOCK_SYNC_MINUTES: '30',
    })
    expect(config.pontotel).toEqual({
      baseUrl: defaultPontoTelBaseUrl,
      username: 'reader',
      password: 'secret',
    })
    expect(config.extraDaysOff).toEqual(['2026-12-24', '2026-12-31'])
    expect(config.syncIntervalMinutes).toBe(30)
  })

  it('rejects a malformed day off', () => {
    expect(() => loadTimeConfig({ TIME_EXTRA_DAYS_OFF: '24/12' })).toThrow()
  })
})

describe('sync loop', () => {
  it('runs on schedule, skips overlapping runs and reports errors', async () => {
    let tick: () => void = () => {}
    const onError = vi.fn()
    let release: () => void = () => {}
    let calls = 0
    const run = () => {
      calls++
      if (calls === 2) return Promise.reject(new Error('provider down'))
      return new Promise<void>((resolve) => {
        release = resolve
      })
    }
    const schedule = (callback: () => void) => {
      tick = callback
      return 1
    }
    const loop = startSyncLoop({ intervalMs: 1000, run, onError, schedule, cancel: () => {} })
    tick()
    expect(await loop.runNow()).toBe(false)
    release()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(await loop.runNow()).toBe(false)
    expect(onError).toHaveBeenCalledOnce()
    loop.stop()
  })
})
