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

  it('records only what the step allows of an output that carries a sealed value', async () => {
    const gateway = createFakeGateway({ reply: { reply: 'Oi, Bia!', decision: 'continue' } })
    const schema = z.object({ reply: z.string(), decision: z.string() })
    const output = await runAgentStep(gateway, log, {
      agent: 'recruiting',
      action: 'conversation',
      subjectRef: 'application:2',
      recordedInput: { messageIds: [] },
      recordedOutput: ({ decision }) => ({ decision }),
      call: { feature: 'reply', system: 's', prompt: 'p', schema },
    })
    expect(output.reply).toBe('Oi, Bia!')
    expect((await log.list('application:2')).map((a) => a.output)).toEqual([{ decision: 'continue' }])
  })

  it('lists the successful actions of the asked agents since a time, newest first', async () => {
    const since = '2030-01-01T00:00:00.000Z'
    await log.record({
      agent: 'work-a',
      action: 'old',
      subjectRef: 'w:1',
      input: null,
      output: null,
      error: null,
      occurredAt: '2029-12-31T23:00:00.000Z',
    })
    await log.record({
      agent: 'work-a',
      action: 'first',
      subjectRef: 'w:1',
      input: null,
      output: null,
      error: null,
      occurredAt: '2030-01-01T10:00:00.000Z',
    })
    await log.record({
      agent: 'work-a',
      action: 'failed',
      subjectRef: 'w:1',
      input: null,
      output: null,
      error: 'boom',
      occurredAt: '2030-01-01T11:00:00.000Z',
    })
    await log.record({
      agent: 'work-b',
      action: 'second',
      subjectRef: 'w:2',
      input: null,
      output: null,
      error: null,
      occurredAt: '2030-01-01T12:00:00.000Z',
    })
    await log.record({
      agent: 'work-c',
      action: 'hidden',
      subjectRef: 'w:3',
      input: null,
      output: null,
      error: null,
      occurredAt: '2030-01-01T13:00:00.000Z',
    })
    const done = await log.done(['work-a', 'work-b'], since)
    expect(done.map((action) => [action.agent, action.action, action.subjectRef])).toEqual([
      ['work-b', 'second', 'w:2'],
      ['work-a', 'first', 'w:1'],
    ])
  })
})
