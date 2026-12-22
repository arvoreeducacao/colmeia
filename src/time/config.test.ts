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
      TIME_CLOCK_SOURCE: 'pontotel',
      PONTOTEL_USERNAME: 'reader',
      PONTOTEL_PASSWORD: 'secret',
      TIME_EXTRA_DAYS_OFF: '2026-12-24, 2026-12-31',
      TIME_CLOCK_SYNC_MINUTES: '30',
    })
    expect(config.pontotel).toEqual({
      baseUrl: defaultPontoTelBaseUrl,
      email: 'reader',
      password: 'secret',
      write: false,
    })
    expect(config.extraDaysOff).toEqual(['2026-12-24', '2026-12-31'])
    expect(config.syncIntervalMinutes).toBe(30)
  })

  it('keeps the time clock import a dry run unless the flag is exactly true', () => {
    const credentials = {
      TIME_CLOCK_SOURCE: 'pontotel',
      PONTOTEL_USERNAME: 'reader',
      PONTOTEL_PASSWORD: 'secret',
    }
    const write = (flag?: string) =>
      loadTimeConfig({ ...credentials, TIME_CLOCK_IMPORT_WRITE: flag }).pontotel?.write
    expect(write()).toBe(false)
    expect(write('1')).toBe(false)
    expect(write('TRUE')).toBe(false)
    expect(write('true')).toBe(true)
  })

  it('keeps the provider off unless it is the chosen source', () => {
    const credentials = { PONTOTEL_USERNAME: 'reader', PONTOTEL_PASSWORD: 'secret' }
    expect(loadTimeConfig(credentials).pontotel).toBeUndefined()
    expect(loadTimeConfig({ ...credentials, TIME_CLOCK_SOURCE: 'colmeia' }).pontotel).toBeUndefined()
  })

  it('rejects a malformed day off', () => {
    expect(() => loadTimeConfig({ TIME_EXTRA_DAYS_OFF: '24/12' })).toThrow()
  })

  it('turns the vacation import off without a source and keeps it a dry run unless told to write', () => {
    expect(loadTimeConfig({}).vacationImport).toBeUndefined()
    const key = JSON.stringify({ client_email: 'reader@example.com', private_key: 'pem' })
    expect(
      loadTimeConfig({ VACATION_SHEET_ID: 'sheet-1', VACATION_SHEET_SERVICE_ACCOUNT_KEY: key })
        .vacationImport,
    ).toEqual({
      source: {
        kind: 'sheets',
        spreadsheetId: 'sheet-1',
        key: { client_email: 'reader@example.com', private_key: 'pem' },
      },
      intervalMinutes: 60,
      write: false,
    })
    expect(
      loadTimeConfig({
        VACATION_IMPORT_FILE: '/data/export.xlsx',
        VACATION_IMPORT_WRITE: 'true',
        VACATION_IMPORT_MINUTES: '30',
      }).vacationImport,
    ).toEqual({ source: { kind: 'file', path: '/data/export.xlsx' }, intervalMinutes: 30, write: true })
  })

  it('reads the sheet without a stored key when told to, even with the key still set', () => {
    const federation = {
      provider: 'projects/1/locations/global/workloadIdentityPools/pool/providers/aws',
      serviceAccount: 'calendar@example.iam.gserviceaccount.com',
    }
    const env = {
      VACATION_SHEET_ID: 'sheet-1',
      VACATION_SHEET_SERVICE_ACCOUNT_KEY: '{"client_email":"a","private_key":"b"}',
      VACATION_SHEET_FEDERATED: 'on',
    }
    expect(() => loadTimeConfig(env)).toThrow('needs GOOGLE_CALENDAR_*')
    expect(
      loadTimeConfig({
        ...env,
        GOOGLE_CALENDAR_PROVIDER: federation.provider,
        GOOGLE_CALENDAR_SERVICE_ACCOUNT: federation.serviceAccount,
      }).vacationImport?.source,
    ).toEqual({ kind: 'sheets-federated', spreadsheetId: 'sheet-1', federation })
  })

  it('refuses a vacation source set halfway or twice', () => {
    expect(() => loadTimeConfig({ VACATION_SHEET_ID: 'sheet-1' })).toThrow('go together')
    expect(() => loadTimeConfig({ VACATION_SHEET_SERVICE_ACCOUNT_KEY: '{}' })).toThrow('go together')
    expect(() =>
      loadTimeConfig({ VACATION_SHEET_ID: 'sheet-1', VACATION_IMPORT_FILE: '/data/x.xlsx' }),
    ).toThrow('not both')
    expect(() =>
      loadTimeConfig({
        VACATION_SHEET_ID: 'sheet/1',
        VACATION_SHEET_SERVICE_ACCOUNT_KEY: '{"client_email":"a","private_key":"b"}',
      }),
    ).toThrow()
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
