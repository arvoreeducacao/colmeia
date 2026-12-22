import { afterEach, describe, expect, it, vi } from 'vitest'
import { TrialRequestError, trialApi } from './api.js'

const token = 'abcdefghijklmnopqrstuvwxyz012345'
const base = `/public/recruiting/trials/${token}`

function answer(status: number, body: unknown) {
  const send = vi.fn(async () => new Response(JSON.stringify(body), { status }))
  vi.stubGlobal('fetch', send)
  return send
}

afterEach(() => vi.unstubAllGlobals())

describe('requests of the exercise', () => {
  it('sends the changed text to be tested', async () => {
    const send = answer(202, { testNo: 1 })
    await trialApi.test(token, 'Peça o contato de quem decide.')
    expect(send).toHaveBeenCalledWith(
      `${base}/exercise/tests`,
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ content: 'Peça o contato de quem decide.' }),
      }),
    )
  })

  it('delivers the chosen test and keeps the reason of a refusal', async () => {
    const send = answer(200, { delivered: 2 })
    await trialApi.deliver(token, 2)
    expect(send).toHaveBeenCalledWith(
      `${base}/exercise/tests/2/deliver`,
      expect.objectContaining({ method: 'POST' }),
    )
    answer(409, { error: 'invalid_state' })
    const refused = trialApi.deliver(token, 2)
    await expect(refused).rejects.toBeInstanceOf(TrialRequestError)
    await expect(refused).rejects.toMatchObject({ code: 'invalid_state' })
  })
})
