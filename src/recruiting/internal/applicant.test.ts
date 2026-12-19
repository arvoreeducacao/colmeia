import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { ModelCall } from '../../agents/gateway.js'
import { people } from '../../core/fixtures.js'
import { CoreStore } from '../../core/store.js'
import { testDatabaseUrl } from '../../db/test-database.js'
import { candidate, createHarness, type Harness } from '../test-harness.js'
import { journeyPrompt } from './applicant.js'

const reading = {
  suggestion: 'advance',
  reason: 'Dois anos na operação, avaliação acima do esperado e o PDI mira prospecção.',
  rows: [
    { kind: 'tenure', value: '2 anos', detail: 'Entrou em 2024 na operação.', tone: 'for' },
    { kind: 'review', value: 'Ciclo 2026 · acima do esperado', detail: 'Organiza a cadência.', tone: 'for' },
    { kind: 'feedback', value: '1 recebido no ano', detail: 'Pede mais delegação.', tone: 'watch' },
  ],
}

describe.skipIf(!testDatabaseUrl)('a person who works here applies by themselves', () => {
  let h: Harness
  let opening = { id: '', slug: '' }
  const prompts: string[] = []

  beforeAll(async () => {
    h = await createHarness()
    h.recruiting.internal.connect({
      signals: {
        inProbation: async () => false,
        lastReview: async (personId) =>
          personId === people.peer
            ? {
                cycle: 'Ciclo 2026',
                signedAt: '2026-07-01T00:00:00Z',
                performance: 'above',
                culture: 'meets',
                strongest: 'Organiza a cadência de ligações do time.',
              }
            : null,
        aims: async () => ['Liderar a prospecção de escolas'],
        probation: async () => ({
          status: 'confirmed',
          startDate: '2024-02-01',
          closedAt: '2024-05-01T12:00:00Z',
        }),
        feedback: async () => [
          {
            situation: 'Na reunião de rede',
            behavior: 'conduziu a pauta',
            impact: 'a escola fechou o plano',
          },
        ],
      },
    })
    h.gateway.answer('recruiting.internal_applicant', (call: ModelCall<unknown>) => {
      prompts.push(call.prompt)
      return reading
    })
    opening = await h.openOpening()
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('holds the application for the people team and reads the journey without the name', async () => {
    await h.apply(opening.slug, candidate('Eva Souza', 'eva@example.com'))
    await h.recruiting.screening.screenPending()
    const applicationId = await h.applicationIdOf('eva@example.com')
    const { rows } = await h.pool.query<{ stage: string; status: string; screened_at: Date | null }>(
      'SELECT stage, status, screened_at FROM recruiting_applications WHERE id = $1',
      [applicationId],
    )
    expect(rows[0]).toMatchObject({ stage: 'screening', status: 'active' })
    expect(rows[0]?.screened_at).not.toBeNull()
    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toContain('performance above')
    expect(prompts[0]).toContain('conduziu a pauta')
    expect(prompts[0]).toContain('confirmed')
    expect(prompts[0]).not.toContain('Eva')
  })

  it('shows the reading and the decision only to the people team', async () => {
    const applicationId = await h.applicationIdOf('eva@example.com')
    const seen = await h.call(people.peopleTeam, 'GET', `/applications/${applicationId}/insider`)
    expect(seen.body.insider).toMatchObject({ personId: people.peer, name: 'Eva', markedBy: null })
    expect(seen.body.insider.reading).toEqual(reading)
    const page = await h.call(people.peopleTeam, 'GET', `/applications/${applicationId}`)
    expect(page.body.stageDecision).toMatchObject({ suggestion: 'advance', reason: reading.reason })
    const leader = await h.call(people.manager, 'GET', `/applications/${applicationId}/insider`)
    expect(leader.body.insider).toBeNull()
    const leaderPage = await h.call(people.manager, 'GET', `/applications/${applicationId}`)
    expect(leaderPage.body.stageDecision).toBeNull()
    expect(JSON.stringify(leaderPage.body)).not.toContain('PDI mira')
  })

  it('puts one item in the inbox of the people team and moves on with one click', async () => {
    const applicationId = await h.applicationIdOf('eva@example.com')
    const list = await h.call(people.peopleTeam, 'GET', '/openings?status=open')
    const row = list.body.openings.find((item: { id: string }) => item.id === opening.id)
    const verdict = row.verdicts.find(
      (item: { applicationId: string }) => item.applicationId === applicationId,
    )
    expect(verdict).toMatchObject({ insider: true, suggestion: 'advance', name: 'Eva Souza' })
    const leaderList = await h.call(people.manager, 'GET', '/openings?status=open')
    const leaderRow = leaderList.body.openings.find((item: { id: string }) => item.id === opening.id)
    expect(leaderRow.verdicts).toEqual([])
    const decided = await h.call(people.peopleTeam, 'POST', `/decisions/${verdict.id}`, {
      optionId: 'advance',
    })
    expect(decided.status).toBe(200)
    const { rows } = await h.pool.query<{ stage: string }>(
      'SELECT stage FROM recruiting_applications WHERE id = $1',
      [applicationId],
    )
    expect(rows[0]?.stage).not.toBe('screening')
  })

  it('lets the people team mark someone who applied with a personal e-mail', async () => {
    await h.apply(opening.slug, candidate('Davi Lima', 'davi.lima@mail.example'))
    await h.recruiting.screening.screenPending()
    const applicationId = await h.applicationIdOf('davi.lima@mail.example')
    expect(
      (await h.call(people.peopleTeam, 'GET', `/applications/${applicationId}/insider`)).body.insider,
    ).toBeNull()
    const refused = await h.call(people.analyst, 'POST', `/applications/${applicationId}/insider`, {
      personId: people.analyst,
    })
    expect(refused.status).toBe(403)
    const marked = await h.call(people.peopleTeam, 'POST', `/applications/${applicationId}/insider`, {
      personId: people.analyst,
    })
    expect(marked.status).toBe(200)
    expect(marked.body.insider).toMatchObject({ personId: people.analyst, markedBy: 'Thaliny' })
    expect(marked.body.insider.reading).toEqual(reading)
  })

  it('finds the person by the personal e-mail or the phone the admission stored', async () => {
    const core = new CoreStore(h.pool, h.vault)
    await core.writeField(people.director, 'personal_email', 'bruno.casa@mail.example')
    await core.writeField(people.ceo, 'phone', '(11) 98888-7777')
    await h.apply(opening.slug, candidate('Bruno Reis', 'Bruno.Casa@mail.example'))
    await h.apply(
      opening.slug,
      candidate('Ana Prado', 'ana.prado@mail.example', { phone: '+55 11 98888-7777' }),
    )
    await h.apply(opening.slug, candidate('Lia Nunes', 'lia.nunes@mail.example'))
    await h.recruiting.screening.screenPending()
    const insiderOf = async (email: string) =>
      (await h.call(people.peopleTeam, 'GET', `/applications/${await h.applicationIdOf(email)}/insider`)).body
        .insider
    expect(await insiderOf('bruno.casa@mail.example')).toMatchObject({ personId: people.director })
    expect(await insiderOf('ana.prado@mail.example')).toMatchObject({ personId: people.ceo })
    expect(await insiderOf('lia.nunes@mail.example')).toBeNull()
    const { rows } = await h.pool.query<{ stage: string; status: string }>(
      'SELECT stage, status FROM recruiting_applications WHERE id = $1',
      [await h.applicationIdOf('bruno.casa@mail.example')],
    )
    expect(rows[0]).toMatchObject({ stage: 'screening', status: 'active' })
  })
})

describe('the journey prompt', () => {
  it('says when there is no data instead of guessing', () => {
    const prompt = journeyPrompt({
      draft: {
        title: 'SDR',
        summary: 'Prospecção.',
        profile: { mustHave: ['ligações'], niceToHave: [] },
        requirements: [],
      } as never,
      team: null,
      position: null,
      personTeam: null,
      tenureMonths: null,
      startDate: null,
      probation: null,
      review: null,
      feedback: [],
      aims: [],
      screening: null,
    })
    expect(prompt).toContain('start date unknown')
    expect(prompt).toContain('no probation period on record')
    expect(prompt).toContain('no signed review yet')
    expect(prompt).toContain('Screening of the application: not done')
  })
})
