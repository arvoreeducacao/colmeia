import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { fixtureSession } from '../../session/fixture-session.js'
import { createHttpRecruitingClient } from './api/client.js'
import { buildExamplePrepKit, exampleCodingIds } from './api/example-coding.js'
import { buildExampleData, exampleIds } from './api/example-data.js'
import { createMockRecruitingClient } from './api/mock.js'
import { type Application, applicationSchema, type CodingAttempt } from './api/schemas.js'
import { ApplicationView } from './application-page.js'
import { CodingAttemptsView } from './coding-page.js'
import { CodingPlanSection, challengeGroups, planLocked, plannedTotal, trialScore } from './coding-plan.js'
import { parseMinutes, repeatable, suggestedMinutes } from './coding-plan-form.js'

const now = new Date(2026, 11, 15, 15, 0)
const data = buildExampleData(now)
const find = (id: string) => data.applications.find((application) => application.id === id) as Application
const livia = find(exampleIds.liviaApplication)
const rita = find(exampleIds.ritaApplication)
const attempts = data.codingAttempts[exampleCodingIds.stockTrial] as CodingAttempt[]
const planClient = {
  getPrepKit: vi.fn(async () => ({ kit: buildExamplePrepKit(), standard: buildExamplePrepKit() })),
  listChallenges: vi.fn(async () => []),
  setCodingPlan: vi.fn(),
  listRecentPlans: vi.fn(async () => []),
  previewCodingNotice: vi.fn(),
  sendCodingNotice: vi.fn(),
}
const reviewClient = {
  reviewCodingAttempt: vi.fn(),
  decideCodingAttempt: vi.fn(),
  getCodingRecording: vi.fn(),
  generateCodingDefense: vi.fn(),
}

const renderAttempts = (application: Application, list: CodingAttempt[], initialAttempt?: string) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <CodingAttemptsView
        data={{ application, attempts: list }}
        now={now}
        initialAttempt={initialAttempt}
        review={{ client: reviewClient, viewerId: fixtureSession.person.id }}
      />
    </MemoryRouter>,
  )

const terms = { format: 'home' as const, model: null, budgetUsd: null }

describe('coding plan rules', () => {
  it('groups attempts by challenge in the planned order', () => {
    const groups = challengeGroups([...attempts].reverse())
    expect(groups.map((group) => [group.position, group.title, group.attempts.length])).toEqual([
      [0, 'Estoque de livros', 2],
      [1, 'Fila de notas', 1],
    ])
  })

  it('averages the trial over every planned challenge and counts an unreached one as zero', () => {
    expect(plannedTotal(attempts, livia.codingTrial?.plan ?? null)).toBe(2)
    expect(trialScore(attempts, 2)).toEqual({ score: 7.1, done: 2 })
    const plan = {
      challengeIds: ['a', 'b', 'c'].map((n) => `00000000-0000-4000-8000-00000000000${n}`),
      minutes: 90,
      locale: 'pt' as const,
      scheduledAt: null,
      ...terms,
    }
    expect(plannedTotal(attempts, plan)).toBe(3)
    expect(trialScore(attempts, 3)).toEqual({ score: 4.7, done: 2 })
    expect(plannedTotal(attempts.slice(0, 2), null)).toBe(1)
    expect(trialScore([attempts[0] as CodingAttempt], 2)).toBeNull()
  })

  it('suggests the sum of the challenge times, inside the allowed range', () => {
    const challenges = data.challenges.filter((challenge) => challenge.status === 'active')
    const ids = challenges.map((challenge) => challenge.id)
    expect(suggestedMinutes(ids, challenges)).toBe(
      challenges.reduce((sum, challenge) => sum + challenge.durationMinutes, 0),
    )
    expect(suggestedMinutes([], challenges)).toBe(10)
    expect(parseMinutes(' 90 ')).toBe(90)
    expect(parseMinutes('9')).toBeNull()
    expect(parseMinutes('601')).toBeNull()
    expect(parseMinutes('1,5')).toBeNull()
  })

  it('offers the setups of other interviews whose challenges are still published', () => {
    const challenges = data.challenges.filter((challenge) => challenge.status === 'active')
    const plan = {
      trialId: '00000000-0000-4000-8000-0000000000aa',
      openingTitle: 'Dev Pleno',
      challengeIds: [challenges[0]?.id as string],
      minutes: 60,
      locale: 'en' as const,
      ...terms,
    }
    const gone = { ...plan, challengeIds: ['00000000-0000-4000-8000-0000000000ff'] }
    expect(repeatable([plan, gone], challenges, 'other')).toEqual([plan])
    expect(repeatable([plan], challenges, plan.trialId)).toEqual([])
  })

  it('locks the plan once the candidate starts or the trial is over', () => {
    expect(planLocked({ status: 'invited', started: false })).toBe(false)
    expect(planLocked({ status: 'invited', started: true })).toBe(true)
    expect(planLocked({ status: 'done', started: false })).toBe(true)
  })
})

describe('coding plan screens', () => {
  it('shows the plan section on the application only for the people team', () => {
    const view = (client?: typeof planClient) =>
      renderToStaticMarkup(
        <MemoryRouter>
          <ApplicationView
            application={rita}
            now={now}
            planClient={client}
            conversation={{
              talk: { by: 'agent' },
              canHold: true,
              onTakeOver: () => {},
              onHandBack: () => {},
              onWrite: async () => null,
            }}
            onApprove={() => {}}
            onReject={() => {}}
            onAsk={async () => {}}
          />
        </MemoryRouter>,
      )
    expect(view(planClient)).toContain('Desafios da prova')
    expect(view(planClient)).toContain('Carregando os desafios')
    expect(view()).not.toContain('Desafios da prova')
  })

  it('loads the published challenges before showing the editor', () => {
    const html = renderToStaticMarkup(
      <CodingPlanSection
        applicationId={rita.id}
        trial={rita.codingTrial as NonNullable<Application['codingTrial']>}
        client={planClient}
      />,
    )
    expect(html).toContain('aria-busy="true"')
    expect(html).toContain('Os desafios rodam nesta ordem, num relógio só.')
  })

  it('splits the attempts page by challenge and explains the trial score', () => {
    const html = renderAttempts(livia, attempts, exampleCodingIds.firstAttempt)
    expect(html).toContain('Desafio 1: Estoque de livros')
    expect(html).toContain('Desafio 2: Fila de notas')
    expect(html).toMatch(/aria-checked="true"[^>]*>Desafio 1: Estoque de livros<\/button>/)
    expect(html).toMatch(/aria-checked="true"[^>]*>Tentativa 1<\/button>/)
    expect(html).toContain('Nota da prova')
    expect(html).toContain('7,1')
    expect(html).toContain('aria-label="Como a nota é calculada"')
    expect(html).toContain('2 de 2 desafios entregues')
    const second = renderAttempts(livia, attempts, exampleCodingIds.thirdAttempt)
    expect(second).toMatch(/aria-checked="true"[^>]*>Desafio 2: Fila de notas<\/button>/)
    expect(second).not.toContain('Tentativa 1')
  })

  it('keeps one challenge pages as they were', () => {
    const single = { ...livia, codingTrial: null }
    const html = renderAttempts(single, attempts.slice(0, 2))
    expect(html).not.toContain('Nota da prova')
    expect(html).not.toContain('Desafio 1:')
    expect(html).toContain('Tentativa 2')
  })
})

describe('coding plan data', () => {
  it('reads the coding trial of an application, null when the server does not send it', () => {
    const { codingTrial: _, ...without } = livia
    expect(applicationSchema.parse(without).codingTrial).toBeNull()
    expect(applicationSchema.parse(livia).codingTrial?.plan?.minutes).toBe(100)
    expect(
      applicationSchema.parse({
        ...rita,
        codingTrial: { id: exampleCodingIds.plannedTrial, status: 'invited' },
      }).codingTrial,
    ).toEqual({
      id: exampleCodingIds.plannedTrial,
      status: 'invited',
      started: false,
      plan: null,
    })
  })

  it('saves a plan in the mock with the same rules as the server', async () => {
    const mock = createMockRecruitingClient({ now: () => now })
    const trial = exampleCodingIds.plannedTrial
    const ids = [exampleCodingIds.queueChallenge, exampleCodingIds.stockChallenge]
    await expect(
      mock.setCodingPlan(trial, {
        challengeIds: [ids[0] as string, ids[0] as string],
        minutes: 60,
        locale: 'pt' as const,
        scheduledAt: null,
        ...terms,
      }),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      mock.setCodingPlan(trial, {
        challengeIds: ids,
        minutes: 700,
        locale: 'pt' as const,
        scheduledAt: null,
        ...terms,
      }),
    ).rejects.toMatchObject({
      status: 400,
    })
    const draft = data.challenges.find((challenge) => challenge.status === 'draft')
    await expect(
      mock.setCodingPlan(trial, {
        challengeIds: [draft?.id as string],
        minutes: 60,
        locale: 'pt' as const,
        scheduledAt: null,
        ...terms,
      }),
    ).rejects.toMatchObject({ status: 422 })
    expect(
      await mock.setCodingPlan(trial, {
        challengeIds: ids,
        minutes: 120,
        locale: 'en',
        scheduledAt: null,
        ...terms,
      }),
    ).toEqual({
      challengeIds: ids,
      minutes: 120,
      locale: 'en',
      scheduledAt: null,
      ...terms,
    })
    expect((await mock.getApplication(exampleIds.ritaApplication)).codingTrial?.plan?.challengeIds).toEqual(
      ids,
    )
    await expect(
      mock.setCodingPlan(exampleCodingIds.stockTrial, {
        challengeIds: ids,
        minutes: 60,
        locale: 'pt' as const,
        scheduledAt: null,
        ...terms,
      }),
    ).rejects.toMatchObject({ status: 409 })
  })

  it('sends the plan to the trial route', async () => {
    const plan = {
      challengeIds: [exampleCodingIds.stockChallenge],
      minutes: 60,
      locale: 'pt' as const,
      scheduledAt: null,
      ...terms,
    }
    const fetcher = vi.fn(async () => Response.json({ plan }))
    const http = createHttpRecruitingClient(fetcher)
    expect(await http.setCodingPlan(exampleCodingIds.plannedTrial, plan)).toEqual(plan)
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(`/api/recruiting/coding/trials/${exampleCodingIds.plannedTrial}/plan`)
    expect(init.method).toBe('PUT')
    expect(JSON.parse(String(init.body))).toEqual(plan)
  })
})
