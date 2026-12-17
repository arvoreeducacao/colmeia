import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  assessmentsListSchema,
  openingDetailSchema,
  openingSetupSchema,
} from '../../web/src/features/recruiting/api/schemas.js'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { type AssessmentCheck, caseHash, checkStatus } from './assessments.js'
import { exampleDraft } from './fixtures.js'
import { scoreOptions } from './setup.js'
import { candidate, createHarness, type Harness } from './test-harness.js'

describe('pass marks and the assessment check', () => {
  it('offers the marks around the published one', () => {
    expect(scoreOptions(7)).toEqual([5, 6, 7, 8, 9])
    expect(scoreOptions(6.5)).toEqual([5, 6, 6.5, 7, 8, 9])
  })

  it('fails the check when the reference does not pass or the weak answer passes', () => {
    const check: AssessmentCheck = {
      name: 'Prova',
      caseHash: 'h',
      referenceScore: 8.5,
      weakScore: 4.5,
      checkedAt: '2026-12-16T13:00:00Z',
    }
    expect(checkStatus(check, 7)).toBe('passed')
    expect(checkStatus(check, 9)).toBe('reference_failed')
    expect(checkStatus({ ...check, weakScore: 7 }, 7)).toBe('weak_passed')
  })

  it('checks again only when the case changes', () => {
    const changed = { ...exampleDraft, assessment: { ...exampleDraft.assessment, case: 'Outro caso.' } }
    expect(caseHash(exampleDraft)).toBe(caseHash({ ...exampleDraft, title: 'Outro título' }))
    expect(caseHash(exampleDraft)).not.toBe(caseHash(changed))
  })
})

describe.skipIf(!testDatabaseUrl)('how an opening runs and the assessments list', () => {
  let h: Harness
  let openingId: string
  let slug: string

  const setup = async (as = people.manager) =>
    openingSetupSchema.parse((await h.call(as, 'GET', `/openings/${openingId}/setup`)).body)
  const passRule = (stageId: string, rule: string, as = people.manager) =>
    h.call(as, 'POST', `/openings/${openingId}/setup/stages/${stageId}/pass-rule`, { rule })

  beforeAll(async () => {
    h = await createHarness()
    ;({ id: openingId, slug } = await h.openOpening())
    await h.apply(slug, candidate('Lia Prado', 'lia@example.org'))
    await h.apply(
      slug,
      candidate('Caio Reis', 'caio@example.org', { assessmentAnswer: 'Uma resposta genérica.' }),
    )
    await h.apply(
      slug,
      candidate('Rui Melo', 'rui@example.org', { resumeText: 'Atendente, mora em Manaus.' }),
    )
    await h.recruiting.screening.screenPending()
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('offers pass marks on the scored stage and keeps the other stages as they are', async () => {
    const current = await setup()
    expect(current.draftChanges).toBeNull()
    const assessment = current.stages.find((stage) => stage.id === 'assessment')
    expect(assessment?.passRule).toEqual({
      current: 'nota 7 ou mais',
      options: ['nota 5 ou mais', 'nota 6 ou mais', 'nota 7 ou mais', 'nota 8 ou mais', 'nota 9 ou mais'],
    })
    const conversation = current.stages.find((stage) => stage.id === 'conversation')
    expect(conversation?.passRule.options).toEqual([conversation?.passRule.current])
  })

  it('answers the error codes of the web client', async () => {
    expect((await passRule('nope', 'nota 8 ou mais')).status).toBe(404)
    expect((await passRule('assessment', 'nota 3 ou mais')).status).toBe(422)
    expect((await passRule('conversation', 'só horário')).status).toBe(422)
    expect(
      (await h.call(people.manager, 'POST', `/openings/${openingId}/setup/test`, { sample: 40 })).status,
    ).toBe(409)
    expect((await h.call(people.manager, 'POST', `/openings/${openingId}/setup/publish`)).status).toBe(409)
    expect((await passRule('assessment', 'nota 8 ou mais', people.peer)).status).toBe(404)
  })

  it('keeps a changed mark as a draft until it is published', async () => {
    const changed = openingSetupSchema.parse((await passRule('assessment', 'nota 9 ou mais')).body)
    expect(changed.draftChanges).toBe(1)
    expect(changed.changes).toEqual([
      { label: 'Prova de IA · para passar', before: 'nota 7 ou mais', after: 'nota 9 ou mais' },
    ])
    const detail = openingDetailSchema.parse(
      (await h.call(people.manager, 'GET', `/openings/${openingId}`)).body,
    )
    expect(detail.stages.find((stage) => stage.id === 'assessment')?.passRule).toBe('nota 7 ou mais')
    const back = openingSetupSchema.parse((await passRule('assessment', 'nota 7 ou mais')).body)
    expect(back.draftChanges).toBeNull()
    expect(back.changes).toEqual([])
  })

  it('replays the last applications against the draft and shows who would change sides', async () => {
    await passRule('assessment', 'nota 9 ou mais', people.peopleTeam)
    const tested = openingSetupSchema.parse(
      (await h.call(people.peopleTeam, 'POST', `/openings/${openingId}/setup/test`, { sample: 40 })).body,
    )
    expect(tested.test).toEqual({
      done: 3,
      total: 3,
      results: [{ label: 'Prova de IA · passariam', before: '1', after: '0' }],
      flipped: 1,
    })
    expect((await setup()).test).toEqual(tested.test)
  })

  it('publishes the draft, and the next application follows the new mark', async () => {
    const published = openingSetupSchema.parse(
      (await h.call(people.manager, 'POST', `/openings/${openingId}/setup/publish`)).body,
    )
    expect(published.draftChanges).toBeNull()
    expect(published.test).toBeNull()
    expect(published.stages.find((stage) => stage.id === 'assessment')?.passRule.current).toBe(
      'nota 9 ou mais',
    )
    await h.apply(slug, candidate('Bia Luz', 'bia@example.org'))
    await h.recruiting.screening.screenPending()
    const record = await h.call(
      people.peopleTeam,
      'GET',
      `/applications/${await h.applicationIdOf('bia@example.org')}/record`,
    )
    expect(record.body.application).toMatchObject({ status: 'rejected', rejectedStage: 'assessment' })
  })

  it('lists an assessment only after the agent checked it, in the shape of the web client', async () => {
    expect(assessmentsListSchema.parse((await h.call(people.manager, 'GET', '/assessments')).body)).toEqual({
      assessments: [],
    })
    expect(await h.recruiting.assessments.checkPending()).toBe(1)
    const list = assessmentsListSchema.parse((await h.call(people.manager, 'GET', '/assessments')).body)
    expect(list.assessments).toEqual([
      expect.objectContaining({
        name: 'Retomar escola que disse agora não',
        kind: 'ai_writing',
        size: { unit: 'minutes', value: 20 },
        openings: ['SDR Júnior'],
        takenLast30Days: 4,
        averageScore: 7.5,
        aiCostCents: null,
        check: 'reference_failed',
      }),
    ])
    expect(await h.recruiting.assessments.checkPending()).toBe(0)
    expect(
      assessmentsListSchema.parse((await h.call(people.peer, 'GET', '/assessments')).body).assessments,
    ).toEqual([])
  })
})
