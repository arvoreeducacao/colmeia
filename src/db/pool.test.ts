import { describe, expect, it } from 'vitest'
import { createPool, POOL_MAX } from './pool.js'

const ROLE_CONNECTION_LIMIT = 20
const LEADER_CONNECTIONS = 1
const TASKS_DURING_DEPLOY = 2

describe('createPool', () => {
  it('keeps two tasks of a rolling deploy under the connection limit of the database role', () => {
    expect(TASKS_DURING_DEPLOY * (POOL_MAX + LEADER_CONNECTIONS)).toBeLessThan(ROLE_CONNECTION_LIMIT)
    const pool = createPool('postgres://user:pass@127.0.0.1:1/none')
    expect(pool.options.max).toBe(POOL_MAX)
    void pool.end()
  })
})
