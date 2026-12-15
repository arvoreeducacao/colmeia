import { describe, expect, it, vi } from 'vitest'
import { exampleOfficePlan } from '../../../../src/org/office-fixtures.js'
import { officePlanPath, saveOfficePlan } from './plan-api.js'

const answer = (status: number, body: unknown) =>
  vi.fn(
    async () =>
      new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }),
  )

describe('saveOfficePlan', () => {
  it('sends the whole plan with PUT and returns the saved one', async () => {
    const saved = { ...exampleOfficePlan, revision: exampleOfficePlan.revision + 1 }
    const fetcher = answer(200, saved)
    expect(await saveOfficePlan(exampleOfficePlan, fetcher)).toEqual({ status: 'saved', plan: saved })
    expect(fetcher).toHaveBeenCalledWith(
      officePlanPath,
      expect.objectContaining({ method: 'PUT', body: JSON.stringify(exampleOfficePlan) }),
    )
  })

  it('tells a stale plan, a refused one and the people who are not in the base apart', async () => {
    expect(
      await saveOfficePlan(exampleOfficePlan, answer(409, { error: 'stale_plan', revision: 9 })),
    ).toEqual({
      status: 'stale',
    })
    expect(await saveOfficePlan(exampleOfficePlan, answer(403, { error: 'forbidden' }))).toEqual({
      status: 'forbidden',
    })
    expect(await saveOfficePlan(exampleOfficePlan, answer(400, { error: 'invalid_plan' }))).toEqual({
      status: 'invalid',
    })
    expect(
      await saveOfficePlan(exampleOfficePlan, answer(422, { error: 'unknown_people', personIds: ['a'] })),
    ).toEqual({ status: 'unknown_people', personIds: ['a'] })
  })

  it('reports a failure when the request does not reach the server', async () => {
    const fetcher = vi.fn(async () => {
      throw new TypeError('offline')
    })
    expect(await saveOfficePlan(exampleOfficePlan, fetcher)).toEqual({ status: 'failed' })
  })
})
