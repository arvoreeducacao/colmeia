import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { createHarness, candidate, type Harness } from './test-harness.js'

describe.skipIf(!testDatabaseUrl)('the funnel through the API', () => {
  let h: Harness
  let opening: { id: string; slug: string }
  const ids: Record<string, string> = {}

  beforeAll(async () => {
    h = await createHarness()
    opening = await h.openOpening()
    const people = {
      camila: candidate('Camila Souza', 'camila@example.com'),
      rui: candidate('Rui Lima', 'rui@example.com', { resumeText: 'Vendedor, mora em Manaus.' }),
      leo: candidate('Leo Reis', 'leo@example.com', { phone: null }),
    }
    for (const [key, body] of Object.entries(people)) {
      await h.apply(opening.slug, body)
      ids[key] = await h.applicationIdOf(body.email)
    }
    await h.recruiting.screening.screenPending()
  })

  afterAll(async () => {
    await h.close()
  })

  it('lists openings with the count per stage and the next human decision', async () => {
    const funnel = (await h.call(people.peopleTeam, 'GET', '/openings')).body.openings[0].funnel
    expect(
      funnel.stages.map((s: { key: string; owner: string; active: number }) => [s.key, s.owner, s.active]),
    ).toEqual([
      ['screening', 'agent', 0],
      ['assessment', 'agent', 0],
      ['conversation', 'agent', 2],
      ['people_interview', 'people_team', 0],
      ['leader_interview', 'leader', 0],
      ['offer', 'people_team', 0],
    ])
    expect(funnel).toMatchObject({
      rejected: 1,
      hired: 0,
      pendingFeedback: 1,
      next: { kind: 'feedback_pending', count: 1 },
    })
  })

  it('opens the candidate page with the screening, the reasons and the history', async () => {
    const page = await h.call(people.manager, 'GET', `/applications/${ids.camila}`)
    expect(page.body.application).toMatchObject({ score: 8.5, screening: { summary: expect.any(String) } })
    expect(page.body.candidate).toMatchObject({ name: 'Camila Souza', email: 'camila@example.com' })
    expect(
      page.body.events.slice(0, 2).map((e: { type: string; byAgent: boolean }) => [e.type, e.byAgent]),
    ).toEqual([
      ['applied', true],
      ['screened', true],
    ])
    expect((await h.call(people.peer, 'GET', `/applications/${ids.camila}`)).status).toBe(404)
  })

  it('lets a person bring back someone the agent rejected, and the reason teaches the next screening', async () => {
    expect(
      (
        await h.call(people.manager, 'POST', `/applications/${ids.rui}/restore`, {
          stage: 'conversation',
          reason: 'Quero de volta',
        })
      ).status,
    ).toBe(403)
    const restored = await h.call(people.peopleTeam, 'POST', `/applications/${ids.rui}/restore`, {
      stage: 'conversation',
      reason: 'Vai se mudar para o Rio em janeiro',
    })
    expect(restored.body.application).toMatchObject({ status: 'active', stage: 'conversation' })
    await h.apply(opening.slug, candidate('Bia Melo', 'bia@example.com'))
    await h.recruiting.screening.screenPending()
    const last = h.gateway.calls.filter((c) => c.feature === 'recruiting.screening').at(-1)?.prompt ?? ''
    expect(last).toContain('a person moved them back because: Vai se mudar para o Rio em janeiro')
  })

  it('moves a candidate only for who owns the stage, and only the people team makes the offer', async () => {
    const id = ids.camila as string
    expect(
      (await h.call(people.manager, 'POST', `/applications/${id}/move`, { stage: 'leader_interview' }))
        .status,
    ).toBe(403)
    expect(
      (await h.call(people.peopleTeam, 'POST', `/applications/${id}/move`, { stage: 'nowhere' })).status,
    ).toBe(400)
    await h.call(people.peopleTeam, 'POST', `/applications/${id}/move`, {
      stage: 'leader_interview',
      note: 'Foi bem',
    })
    const leaders = await h.call(people.manager, 'GET', '/openings')
    expect(leaders.body.openings[0].funnel.next).toEqual({ kind: 'people_waiting', count: 1 })
    expect(
      (await h.call(people.manager, 'POST', `/applications/${id}/move`, { stage: 'offer' })).status,
    ).toBe(403)
    expect(
      (await h.call(people.director, 'POST', `/applications/${id}/move`, { stage: 'people_interview' }))
        .status,
    ).toBe(200)
    await h.call(people.peopleTeam, 'POST', `/applications/${id}/move`, { stage: 'offer' })
    expect((await h.call(people.manager, 'POST', `/applications/${id}/hire`)).status).toBe(403)
    expect(
      (await h.call(people.peopleTeam, 'POST', `/applications/${id}/hire`)).body.application.status,
    ).toBe('hired')
    const page = await h.call(people.peopleTeam, 'GET', `/applications/${id}`)
    expect(page.body.events.at(-1)).toMatchObject({
      type: 'hired',
      actor: { id: people.peopleTeam },
      byAgent: false,
    })
  })

  it('rejects with a reason, writes the feedback and sends it in a batch the people team approves', async () => {
    const rejected = await h.call(people.peopleTeam, 'POST', `/applications/${ids.leo}/reject`, {
      reason: 'Prefere vaga só remota',
    })
    expect(rejected.body.application.status).toBe('rejected')
    const pending = await h.call(
      people.peopleTeam,
      'GET',
      `/openings/${opening.id}/applications?feedback=pending`,
    )
    const pendingIds = pending.body.applications.map((a: { id: string }) => a.id)
    expect(pendingIds).toContain(ids.leo)
    expect(
      (
        await h.call(people.manager, 'POST', `/openings/${opening.id}/feedback/send`, {
          applicationIds: pendingIds,
        })
      ).status,
    ).toBe(403)
    const before = h.messenger.sent.length
    const sent = await h.call(people.peopleTeam, 'POST', `/openings/${opening.id}/feedback/send`, {
      applicationIds: pendingIds,
    })
    expect(sent.body).toEqual({ sent: pendingIds.length })
    expect(h.messenger.sent.slice(before).every((m) => m.channel === 'email')).toBe(true)
    expect(h.messenger.sent.slice(before).map((m) => m.body)).toContain(
      'Obrigado pela conversa. Seguimos com outras pessoas nesta vaga.',
    )
    expect(
      (await h.call(people.peopleTeam, 'GET', `/openings/${opening.id}/applications?feedback=pending`)).body
        .applications,
    ).toEqual([])
    expect(
      (
        await h.call(people.peopleTeam, 'POST', `/applications/${ids.leo}/restore`, {
          stage: 'conversation',
          reason: 'Mudou de ideia',
        })
      ).status,
    ).toBe(409)
  })

  it('takes instructions for the agent of one opening from its leader', async () => {
    expect(
      (
        await h.call(people.peer, 'POST', `/openings/${opening.id}/lessons`, {
          step: 'screening',
          lesson: 'x'.repeat(5),
        })
      ).status,
    ).toBe(404)
    await h.call(people.manager, 'POST', `/openings/${opening.id}/lessons`, {
      step: 'screening',
      lesson: 'Experiência com escolas pesa a favor',
    })
    await h.apply(opening.slug, candidate('Caio Nunes', 'caio@example.com'))
    await h.recruiting.screening.screenPending()
    const last = h.gateway.calls.filter((c) => c.feature === 'recruiting.screening').at(-1)?.prompt ?? ''
    expect(last).toContain('Experiência com escolas pesa a favor')
  })
})
