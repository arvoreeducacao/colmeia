import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { candidate, createHarness, type Harness } from './test-harness.js'

describe.skipIf(!testDatabaseUrl)('applications with the AI assessment and screening', () => {
  let h: Harness
  let opening: { id: string; slug: string }

  beforeAll(async () => {
    h = await createHarness()
    opening = await h.openOpening()
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('shows the AI assessment and takes applications without sign-in', async () => {
    const assessment = await h.app.request(`/public/recruiting/openings/${opening.slug}/assessment`)
    expect(await assessment.json()).toMatchObject({ maxChars: 600, timeLimitMinutes: 20 })
    expect((await h.app.request('/public/recruiting/openings/missing/assessment')).status).toBe(404)
    const strong = candidate('Camila Souza', 'camila@example.com')
    expect((await h.apply(opening.slug, strong)).status).toBe(202)
    expect((await h.apply(opening.slug, strong)).status).toBe(202)
    expect(
      (
        await h.apply(
          opening.slug,
          candidate('Rui Lima', 'rui@example.com', { resumeText: 'Vendedor, mora em Manaus.' }),
        )
      ).status,
    ).toBe(202)
    expect(
      (
        await h.apply(
          opening.slug,
          candidate('Iara Dias', 'iara@example.com', { assessmentAnswer: 'Uma resposta genérica.' }),
        )
      ).status,
    ).toBe(202)
    expect(
      (await h.apply(opening.slug, candidate('X', 'x@example.com', { assessmentAnswer: 'a'.repeat(601) })))
        .status,
    ).toBe(400)
    expect((await h.apply(opening.slug, { name: 'Sem e-mail' })).status).toBe(400)
    expect((await h.apply('missing', strong)).status).toBe(404)
  })

  it('screens each application with a score and a reason the people team can read', async () => {
    expect(await h.recruiting.screening.screenPending()).toBe(3)
    expect(await h.recruiting.screening.screenPending()).toBe(0)
    const list = await h.call(people.manager, 'GET', `/openings/${opening.id}/applications`)
    const byName = Object.fromEntries(
      list.body.applications.map((a: { candidate: { name: string } }) => [a.candidate.name, a]),
    )
    expect(byName['Camila Souza']).toMatchObject({ status: 'active', stage: 'conversation', score: 8.5 })
    expect(byName['Rui Lima']).toMatchObject({
      status: 'rejected',
      rejectedStage: 'screening',
      rejectedByAgent: true,
      rejectionReason: 'Mora fora do Rio e a vaga pede três dias no escritório.',
      feedbackStatus: 'pending',
    })
    expect(byName['Iara Dias']).toMatchObject({ status: 'rejected', rejectedStage: 'assessment', score: 4.5 })
    expect(byName['Iara Dias'].rejectionReason).toContain('abaixo de 7')
    const prompt = h.gateway.calls.find((c) => c.feature === 'recruiting.screening')?.prompt ?? ''
    expect(prompt).not.toContain('camila@example.com')
    expect(prompt).not.toContain('Camila Souza')
  })

  it('counts where the applications came from, for the people team only', async () => {
    const other = await h.openOpening()
    await h.apply(other.slug, candidate('Bia Melo', 'bia@example.com', { source: 'linkedin' }))
    await h.apply(other.slug, candidate('Davi Rocha', 'davi@example.com'))
    await h.apply(other.slug, candidate('Lia Prado', 'lia@example.com', { source: 'linkedin' }))
    const { status, body } = await h.call(people.peopleTeam, 'GET', `/openings/${other.id}/sources`)
    expect(status).toBe(200)
    expect(body).toEqual({
      total: 3,
      sources: [
        { source: 'linkedin', count: 2 },
        { source: 'careers_page', count: 1 },
      ],
    })
    expect((await h.call(people.manager, 'GET', `/openings/${other.id}/sources`)).status).toBe(403)
  })

  it('feeds the rejection reasons of the opening into the next screening', async () => {
    await h.apply(opening.slug, candidate('Leo Reis', 'leo@example.com', { phone: null }))
    await h.recruiting.screening.screenPending()
    const last = h.gateway.calls.filter((c) => c.feature === 'recruiting.screening').at(-1)?.prompt ?? ''
    expect(last).toContain('the agent rejected at screening: Mora fora do Rio')
    expect(last).toContain('the agent rejected at assessment: Nota 4,5')
  })

  it('keeps an application waiting when the agent fails, and screens it on the next run', async () => {
    const screening = h.gateway.calls.length
    h.gateway.answer('recruiting.screening', () => {
      throw new Error('gateway down')
    })
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    await h.apply(opening.slug, candidate('Nina Costa', 'nina@example.com'))
    expect(await h.recruiting.screening.screenPending()).toBe(0)
    expect(error).toHaveBeenCalled()
    error.mockRestore()
    expect(h.gateway.calls.length).toBeGreaterThan(screening)
    const id = await h.applicationIdOf('nina@example.com')
    expect((await h.recruiting.store.getApplication(id))?.screenedAt).toBeNull()
    expect((await h.recruiting.store.listUnscreened()).map((row) => row.id)).toEqual([id])
    expect(await h.recruiting.store.listUnscreened(10, [id])).toEqual([])
  })
})
