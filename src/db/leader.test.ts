import { randomInt } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { connectLockSession, type LockSession, runAsLeader } from './leader.js'
import { testDatabaseUrl } from './test-database.js'

type FakeSession = LockSession & { fail(error: Error): void; ended: boolean }

function fakeSession(answers: Array<boolean | Error>): FakeSession {
  let onError: ((error: Error) => void) | null = null
  const session: FakeSession = {
    ended: false,
    async query(text) {
      if (text === 'SELECT 1') return { rows: [{ '?column?': 1 }] }
      const answer = answers.shift() ?? false
      if (answer instanceof Error) throw answer
      return { rows: [{ locked: answer }] }
    },
    on(_event, listener) {
      onError = listener
      return session
    },
    async end() {
      session.ended = true
    },
    fail(error) {
      onError?.(error)
    },
  }
  return session
}

const until = async (check: () => boolean) => {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 5))
  expect(check()).toBe(true)
}

describe('runAsLeader', () => {
  it('waits until the lock is free and then leads once', async () => {
    const session = fakeSession([false, false, true])
    const onLead = vi.fn()
    const leader = runAsLeader({
      key: 1,
      connect: async () => session,
      onLead,
      onLost: vi.fn(),
      sleep: async () => undefined,
    })
    await until(() => leader.leading)
    expect(onLead).toHaveBeenCalledTimes(1)
    await leader.stop()
    expect(session.ended).toBe(true)
  })

  it('reconnects after a failed connection or query', async () => {
    const broken = fakeSession([new Error('connection reset')])
    const healthy = fakeSession([true])
    const connect = vi
      .fn<() => Promise<LockSession>>()
      .mockRejectedValueOnce(new Error('database down'))
      .mockResolvedValueOnce(broken)
      .mockResolvedValueOnce(healthy)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const leader = runAsLeader({
      key: 1,
      connect,
      onLead: vi.fn(),
      onLost: vi.fn(),
      sleep: async () => undefined,
    })
    await until(() => leader.leading)
    expect(connect).toHaveBeenCalledTimes(3)
    expect(broken.ended).toBe(true)
    warn.mockRestore()
    await leader.stop()
  })

  it('reports the loss when the session holding the lock breaks', async () => {
    const session = fakeSession([true])
    const onLost = vi.fn()
    const leader = runAsLeader({
      key: 1,
      connect: async () => session,
      onLead: vi.fn(),
      onLost,
      sleep: async () => undefined,
    })
    await until(() => leader.leading)
    session.fail(new Error('terminating connection'))
    expect(onLost).toHaveBeenCalledTimes(1)
    expect(leader.leading).toBe(false)
    await leader.stop()
  })

  it('reports the loss when the heartbeat fails', async () => {
    const session = fakeSession([true])
    session.query = vi.fn(async (text: string) => {
      if (text === 'SELECT 1') throw new Error('timeout')
      return { rows: [{ locked: true }] }
    })
    const onLost = vi.fn()
    const leader = runAsLeader({
      key: 1,
      connect: async () => session,
      onLead: vi.fn(),
      onLost,
      heartbeatMs: 5,
      sleep: async () => undefined,
    })
    await until(() => onLost.mock.calls.length === 1)
    expect(leader.leading).toBe(false)
    await leader.stop()
  })

  it('does not lead after being stopped', async () => {
    const onLead = vi.fn()
    const leader = runAsLeader({
      key: 1,
      connect: async () => fakeSession([false]),
      onLead,
      onLost: vi.fn(),
      sleep: () => new Promise((resolve) => setTimeout(resolve, 5)),
    })
    await leader.stop()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(onLead).not.toHaveBeenCalled()
  })
})

describe.skipIf(!testDatabaseUrl)('runAsLeader on Postgres', () => {
  it('lets one copy lead and hands over when it stops', async () => {
    const key = randomInt(1_000_000, 2_000_000_000)
    const connect = connectLockSession(testDatabaseUrl as string)
    const first = runAsLeader({ key, connect, onLead: vi.fn(), onLost: vi.fn(), retryMs: 20 })
    await until(() => first.leading)
    const secondLead = vi.fn()
    const second = runAsLeader({ key, connect, onLead: secondLead, onLost: vi.fn(), retryMs: 20 })
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(second.leading).toBe(false)
    expect(secondLead).not.toHaveBeenCalled()
    await first.stop()
    await until(() => second.leading)
    expect(secondLead).toHaveBeenCalledTimes(1)
    await second.stop()
  })
})
