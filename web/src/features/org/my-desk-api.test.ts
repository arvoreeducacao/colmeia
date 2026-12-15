import { describe, expect, it } from 'vitest'
import { exampleOrg } from '../../../../src/org/fixtures.js'
import { buildOfficeMap } from '../../../../src/org/office.js'
import { exampleDeskId, exampleOfficePlan } from '../../../../src/org/office-fixtures.js'
import { layoutPlan } from '../../../../src/org/plan.js'
import { saveMyDesk } from './my-desk-api.js'

const office = buildOfficeMap({ ...layoutPlan(exampleOfficePlan), ...exampleOrg, today: '2026-12-15' })

const answering =
  (status: number, body: unknown, calls: RequestInit[] = []) =>
  async (_input: string, init?: RequestInit) => {
    if (init) calls.push(init)
    return new Response(body === undefined ? null : JSON.stringify(body), { status })
  }

describe('saving my desk', () => {
  it('sends only the desk id with PUT and reads the new map', async () => {
    const calls: RequestInit[] = []
    const outcome = await saveMyDesk(
      exampleDeskId(4, 7),
      answering(200, { deskId: exampleDeskId(4, 7), office }, calls),
    )
    expect(outcome).toEqual({ status: 'saved', office })
    expect(calls[0]?.method).toBe('PUT')
    expect(calls[0]?.body).toBe(JSON.stringify({ deskId: exampleDeskId(4, 7) }))
  })

  it('reads a refusal with the fresh map', async () => {
    expect(await saveMyDesk(exampleDeskId(4, 25), answering(409, { error: 'desk_taken', office }))).toEqual({
      status: 'desk_taken',
      office,
    })
    expect(
      await saveMyDesk(exampleDeskId(4, 30), answering(409, { error: 'desk_reserved', office })),
    ).toEqual({
      status: 'desk_reserved',
      office,
    })
    expect(await saveMyDesk(exampleDeskId(9, 9), answering(404, { error: 'unknown_desk', office }))).toEqual({
      status: 'unknown_desk',
      office,
    })
  })

  it('asks for a reload when a refusal has no map', async () => {
    expect(await saveMyDesk(exampleDeskId(4, 25), answering(409, undefined))).toEqual({
      status: 'desk_taken',
      office: null,
    })
    expect(await saveMyDesk(exampleDeskId(4, 25), answering(404, { error: 'x' }))).toEqual({
      status: 'unknown_desk',
      office: null,
    })
  })

  it('tells a new hire apart from a failure', async () => {
    expect(await saveMyDesk(null, answering(403, { error: 'not_present' }))).toEqual({
      status: 'not_present',
    })
    expect(await saveMyDesk(null, answering(500, {}))).toEqual({ status: 'failed' })
    expect(await saveMyDesk(null, answering(200, { nope: true }))).toEqual({ status: 'failed' })
    expect(
      await saveMyDesk(null, async () => {
        throw new Error('offline')
      }),
    ).toEqual({ status: 'failed' })
  })
})
