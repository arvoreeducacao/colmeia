import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../../core/fixtures.js'
import { testDatabaseUrl } from '../../db/test-database.js'
import { candidate, createHarness, type Harness, NOW } from '../test-harness.js'
import type { VoiceClient } from './voice.js'

const scenario = (title: string) => ({
  title,
  kind: 'cold_call',
  difficulty: 'easy',
  personaName: 'Marta',
  personaRole: 'diretora',
  schoolName: 'Escola Horizonte',
  persona: { manner: 'Direta.', facts: [], objections: [], acceptance: 'the caller offers a date' },
  briefing: ['Primeira ligação.'],
  objective: 'Marcar uma reunião',
  scorecard: ['Marcou?'],
})

describe.skipIf(!testDatabaseUrl)('the simulated call planned for one opening', () => {
  let h: Harness
  let openingId = ''
  let slug = ''
  const ids: string[] = []
  const put = (as: string, plan: unknown, opening = openingId) =>
    h.call(as, 'PUT', `/sales-call/plans/${opening}`, plan)
  const plan = () => ({
    scenarioIds: [ids[1]],
    exerciseId: null,
    pitch: '  Uma plataforma.  ',
    inviteDays: 3,
  })

  beforeAll(async () => {
    h = await createHarness(
      {},
      {
        voice: {
          client: {} as VoiceClient,
          config: { apiKey: 'x', llmKey: 'l'.repeat(32), baseUrl: 'https://people.example.com' },
        },
      },
    )
    for (const title of ['Primeiro', 'Segundo']) {
      const { body } = await h.call(people.peopleTeam, 'POST', '/sales-call/scenarios', scenario(title))
      ids.push(body.scenario.id)
    }
    const opening = await h.openOpening()
    openingId = opening.id
    slug = opening.slug
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('lists only openings that have the call and rejects a plan for the others', async () => {
    expect((await h.call(people.peopleTeam, 'GET', '/sales-call/plans')).body.openings).toEqual([])
    const averages = await h.call(people.peopleTeam, 'GET', '/sales-call/team-averages')
    expect(averages.body).toEqual({ available: false, scenarios: [] })
    expect((await put(people.peopleTeam, plan())).status).toBe(404)
    await h.call(people.manager, 'POST', `/openings/${openingId}/trials`, { kind: 'sales_call' })
    const { openings } = (await h.call(people.peopleTeam, 'GET', '/sales-call/plans')).body
    expect(openings).toMatchObject([{ openingId, plan: null }])
  })

  it('saves the plan for the people team only and checks what it uses', async () => {
    expect((await put(people.manager, plan())).status).toBe(403)
    expect((await put(people.peopleTeam, { ...plan(), scenarioIds: [] })).status).toBe(400)
    expect((await put(people.peopleTeam, { ...plan(), scenarioIds: [ids[0], ids[0]] })).status).toBe(400)
    expect((await put(people.peopleTeam, { ...plan(), exerciseId: crypto.randomUUID() })).status).toBe(400)
    expect((await put(people.peopleTeam, { ...plan(), inviteDays: 60 })).status).toBe(400)
    const saved = await put(people.peopleTeam, plan())
    expect(saved.body.plan).toEqual({ ...plan(), pitch: 'Uma plataforma.' })
  })

  it('gives the candidate the calls, the text and the deadline of the opening', async () => {
    await h.apply(slug, candidate('Camila Souza', 'camila@example.com', { phone: null }))
    const application = await h.applicationIdOf('camila@example.com')
    await h.recruiting.screening.screenPending()
    await h.call(people.peopleTeam, 'POST', `/applications/${application}/move`, { stage: 'sales_call' })
    const token = h.messenger.sent.at(-1)?.body.match(/\/public\/trial\/([\w-]+)/)?.[1]
    const read = async () => (await h.app.request(`/public/recruiting/trials/${token}`)).json()
    const overview = await read()
    expect(overview).toMatchObject({
      pitch: 'Uma plataforma.',
      exercise: null,
      steps: [{ title: 'Segundo' }],
      expiresAt: new Date(NOW.getTime() + 3 * 86_400_000).toISOString(),
    })
    await put(people.peopleTeam, { ...plan(), scenarioIds: [ids[0]], pitch: null })
    expect(await read()).toMatchObject({ pitch: 'Uma plataforma.', steps: [{ title: 'Segundo' }] })
  })
})
