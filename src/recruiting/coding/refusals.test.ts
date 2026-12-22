import { describe, expect, it } from 'vitest'
import { createRefusalLog, refusalOfSocket } from './refusals.js'

describe('the log of refused sandbox answers', () => {
  it('writes one line per minute for the same refusal', () => {
    const lines: string[] = []
    let now = 0
    const log = createRefusalLog(
      (line) => lines.push(line),
      () => now,
    )
    const refusal = { kind: 'redirect', step: '/files', scope: 's1' } as const
    log(refusal)
    log(refusal)
    log({ ...refusal, scope: 's2' })
    now = 60_000
    log(refusal)
    expect(lines.map((line) => JSON.parse(line).scope)).toEqual(['s1', 's2', 's1'])
    expect(JSON.parse(lines[0] as string)).toEqual({ event: 'sandbox_answer_refused', ...refusal })
  })

  it('tells a refusal of the socket from a plain failure', () => {
    expect(refusalOfSocket(new Error('Unexpected server response: 302'))).toBe('redirect')
    expect(refusalOfSocket(new Error('Unexpected server response: 502'))).toBeNull()
    expect(
      refusalOfSocket(Object.assign(new Error('max'), { code: 'WS_ERR_UNSUPPORTED_MESSAGE_LENGTH' })),
    ).toBe('too_large')
  })
})
