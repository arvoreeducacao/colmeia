import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { openTestDatabase, testDatabaseUrl } from '../db/test-database.js'
import { AgentActionLog, runAgentStep } from './actions.js'
import { createFakeGateway } from './fake-gateway.js'

describe.skipIf(!testDatabaseUrl)('agent action log', () => {
  let log: AgentActionLog
  let close: () => Promise<void>

  beforeAll(async () => {
    const db = await openTestDatabase()
    close = db.close
    log = new AgentActionLog(db.pool)
  })

  afterAll(async () => {
    await close()
  })

  it('records the recorded input and the output of each step, and the error when it fails', async () => {
    const gateway = createFakeGateway({ ok: { score: 8 } })
    const schema = z.object({ score: z.number() })
    const step = {
      agent: 'recruiting',
      action: 'screen',
      subjectRef: 'application:1',
      recordedInput: { ref: 'x' },
    }
    expect(
      await runAgentStep(gateway, log, {
        ...step,
        call: { feature: 'ok', system: 's', prompt: 'secret', schema },
      }),
    ).toEqual({ score: 8 })
    await expect(
      runAgentStep(gateway, log, { ...step, call: { feature: 'missing', system: 's', prompt: 'p', schema } }),
    ).rejects.toThrow()
    const actions = await log.list('application:1')
    expect(actions.map((a) => [a.input, a.output, a.error])).toEqual([
      [{ ref: 'x' }, { score: 8 }, null],
      [{ ref: 'x' }, null, 'no fake answer for missing'],
    ])
    expect(JSON.stringify(actions)).not.toContain('secret')
  })
})
