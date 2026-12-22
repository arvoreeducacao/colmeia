import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeFetch, headerOf } from '../accounts/fake-fetch.js'
import { CoreEventBus } from '../core/events.js'
import { person, sourceOf, team } from './fixtures.js'
import {
  DirectoryPusher,
  directoryPushConfigOf,
  PUSH_DELAY_MS,
  PUSH_INTERVAL_MS,
  pushDirectory,
} from './push.js'

const sales = team('Sales')
const lead = person('lead@example.com', { team: sales })
const ana = person('ana@example.com', { team: sales, leader: lead })
const gone = person('gone@example.com', { team: sales, status: 'offboarded' })
const source = sourceOf([lead, ana, gone], [sales])
const config = {
  baseUrl: 'https://polen.example.com/gateway',
  apiKey: 'write-1',
  accessHeaders: {},
  groupingTeams: ['Institucional'],
}
const quiet = { log: () => undefined, error: () => undefined }

describe('directoryPushConfigOf', () => {
  it('is off unless both the address and the key are set', () => {
    expect(directoryPushConfigOf({ POLEN_COLMEIA_URL: 'https://polen.example.com' })).toBeNull()
    expect(directoryPushConfigOf({ POLEN_DIRECTORY_KEY: 'write-1' })).toBeNull()
    expect(
      directoryPushConfigOf({
        POLEN_COLMEIA_URL: 'https://polen.example.com/gateway/',
        POLEN_DIRECTORY_KEY: 'write-1',
        INTERNAL_ACCESS_CLIENT_ID: 'id-1',
        INTERNAL_ACCESS_CLIENT_SECRET: 'secret-1',
      }),
    ).toEqual({
      baseUrl: 'https://polen.example.com/gateway',
      apiKey: 'write-1',
      accessHeaders: { 'cf-access-client-id': 'id-1', 'cf-access-client-secret': 'secret-1' },
      groupingTeams: ['Institucional'],
    })
  })

  it('reads the grouping teams from a list, and an empty one turns them off', () => {
    const env = { POLEN_COLMEIA_URL: 'https://polen.example.com', POLEN_DIRECTORY_KEY: 'write-1' }
    expect(
      directoryPushConfigOf({ ...env, POLEN_GROUPING_TEAMS: 'Corporate, Shared ' })?.groupingTeams,
    ).toEqual(['Corporate', 'Shared'])
    expect(directoryPushConfigOf({ ...env, POLEN_GROUPING_TEAMS: '' })?.groupingTeams).toEqual([])
  })

  it('refuses an address that is not https', () => {
    expect(() =>
      directoryPushConfigOf({ POLEN_COLMEIA_URL: 'http://polen.example.com', POLEN_DIRECTORY_KEY: 'k' }),
    ).toThrow('POLEN_COLMEIA_URL must be an https URL')
  })
})

describe('pushDirectory', () => {
  it('sends the team below a grouping team as the area', async () => {
    const { fetcher, calls } = fakeFetch({
      'https://polen.example.com/gateway/internal/colmeia/directory': [{}],
    })
    const board = team('Board')
    const support = team('Support', team('Institucional', board))
    const parent = { ...team('Institucional', board), id: support.parentId ?? '' }
    await pushDirectory(
      config,
      sourceOf([person('eva@example.com', { team: support })], [board, parent, support]),
      fetcher,
    )
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      people: [{ email: 'eva@example.com', area: 'Support', managerEmail: null }],
    })
  })

  it('puts the whole list with the write key', async () => {
    const { fetcher, calls } = fakeFetch({
      'https://polen.example.com/gateway/internal/colmeia/directory': [{}],
    })
    expect(await pushDirectory(config, source, fetcher)).toBe(2)
    expect(calls[0]?.init?.method).toBe('PUT')
    expect(calls[0]?.init?.redirect).toBe('manual')
    expect(headerOf(calls[0], 'x-api-key')).toBe('write-1')
    expect(headerOf(calls[0], 'content-type')).toBe('application/json')
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      people: [
        { email: 'lead@example.com', area: 'Sales', managerEmail: null },
        { email: 'ana@example.com', area: 'Sales', managerEmail: 'lead@example.com' },
      ],
    })
  })

  it('fails on an error answer', async () => {
    const { fetcher } = fakeFetch({ 'https://polen.example.com': [{ status: 401 }] })
    await expect(pushDirectory(config, source, fetcher)).rejects.toThrow('directory push answered 401')
  })
})

describe('DirectoryPusher', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('sends once, two minutes after the last change', async () => {
    const { fetcher, calls } = fakeFetch({ 'https://polen.example.com': [{}, {}] })
    const events = new CoreEventBus()
    const pusher = new DirectoryPusher({ config, source, fetcher, log: quiet })
    pusher.listen(events)
    events.emit('person.updated', ana)
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS - 1000)
    events.emit('team.updated', sales)
    events.emit('person.created', lead)
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS - 1000)
    expect(calls).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(1000)
    await pusher.idle()
    expect(calls).toHaveLength(1)
    events.emit('person.offboarded', gone)
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS)
    await pusher.idle()
    expect(calls).toHaveLength(2)
  })

  it('never sends without a change', async () => {
    const { fetcher, calls } = fakeFetch({ 'https://polen.example.com': [{}] })
    new DirectoryPusher({ config, source, fetcher, log: quiet }).listen(new CoreEventBus())
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS * 10)
    expect(calls).toHaveLength(0)
  })

  it('sends the whole list at start and again every hour', async () => {
    const { fetcher, calls } = fakeFetch({ 'https://polen.example.com': [{}, {}, {}] })
    const pusher = new DirectoryPusher({ config, source, fetcher, log: quiet })
    pusher.start()
    await pusher.idle()
    expect(calls).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(PUSH_INTERVAL_MS - 1000)
    await pusher.idle()
    expect(calls).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1000)
    await pusher.idle()
    expect(calls).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(PUSH_INTERVAL_MS)
    await pusher.idle()
    expect(calls).toHaveLength(3)
  })

  it('logs a failure without values and keeps listening', async () => {
    const { fetcher, calls } = fakeFetch({ 'https://polen.example.com': [{ status: 503 }, {}] })
    const errors: string[] = []
    const events = new CoreEventBus()
    const pusher = new DirectoryPusher({
      config,
      source,
      fetcher,
      log: { log: () => undefined, error: (line: string) => errors.push(line) },
    })
    pusher.listen(events)
    events.emit('person.updated', ana)
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS)
    await pusher.idle()
    expect(errors).toEqual(['directory push failed: directory push answered 503'])
    events.emit('person.updated', ana)
    await vi.advanceTimersByTimeAsync(PUSH_DELAY_MS)
    await pusher.idle()
    expect(calls).toHaveLength(2)
  })
})
