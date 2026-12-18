import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  assessmentsListSchema,
  openingSetupSchema,
  writingAssessmentSchema,
  writingAssessmentsListSchema,
} from '../../../web/src/features/recruiting/api/schemas.js'
import { people } from '../../core/fixtures.js'
import { testDatabaseUrl } from '../../db/test-database.js'
import { exampleDraft } from '../fixtures.js'
import { createHarness, type Harness } from '../test-harness.js'
import { writingCaseHash, writingCheckStatus } from './service.js'
import type { WritingAssessment } from './types.js'

const input = {
  title: 'Responder um cliente irritado por e-mail',
  case: 'Uma diretora escreve pela terceira vez: os alunos não conseguem entrar no aplicativo desde segunda.',
  rubric: ['Reconhece o problema sem culpar a escola.', 'Dá um prazo concreto para o próximo contato.'],
  timeLimitMinutes: 25,
  maxChars: 1500,
}

const REFERENCE = 'Sinto muito pela espera. Hoje às 16h te escrevo com a causa e o prazo.'
const WEAK = 'Olá, obrigado pelo contato, vamos verificar.'

describe('the written assessment check', () => {
  const entry: WritingAssessment = {
    ...input,
    id: '00000000-0000-4000-8000-000000000001',
    checkReport: null,
    status: 'active',
    createdBy: null,
    createdAt: '2026-12-18T12:00:00Z',
    updatedAt: '2026-12-18T12:00:00Z',
  }
  const report = { caseHash: writingCaseHash(entry), referenceScore: 8, weakScore: 4, checkedAt: 'x' }

  it('is pending until checked, and again after the case changes', () => {
    expect(writingCheckStatus(entry)).toBe('pending')
    expect(writingCheckStatus({ ...entry, checkReport: report })).toBe('passed')
    expect(writingCheckStatus({ ...entry, case: 'Outro caso.', checkReport: report })).toBe('pending')
    expect(writingCheckStatus({ ...entry, title: 'Outro nome', checkReport: report })).toBe('passed')
  })

  it('fails when the reference does not pass or the weak answer passes', () => {
    expect(writingCheckStatus({ ...entry, checkReport: { ...report, referenceScore: 6 } })).toBe(
      'reference_failed',
    )
    expect(writingCheckStatus({ ...entry, checkReport: { ...report, weakScore: 7 } })).toBe('weak_passed')
  })
})

describe.skipIf(!testDatabaseUrl)('the written assessment library', () => {
  let h: Harness
  let openingId: string
  let assessmentId: string

  const setup = async () =>
    openingSetupSchema.parse((await h.call(people.manager, 'GET', `/openings/${openingId}/setup`)).body)
  const draftOf = async () => (await h.recruiting.store.getOpening(openingId))?.draft

  beforeAll(async () => {
    h = await createHarness()
    ;({ id: openingId } = await h.openOpening())
    h.gateway.answer('recruiting.writing_check', {
      name: 'Cliente irritado',
      referenceAnswer: REFERENCE,
      weakAnswer: WEAK,
    })
    h.gateway.answer('recruiting.writing_grade', (call: { prompt: string }) => ({
      score: call.prompt.includes(REFERENCE) ? 8.5 : 3,
      criteria: [{ criterion: 'Prazo', met: call.prompt.includes(REFERENCE), note: 'nota' }],
    }))
  })

  afterAll(async () => {
    await h?.close()
  })

  it('lets only the people team write an assessment', async () => {
    expect((await h.call(people.manager, 'POST', '/writing-assessments', input)).status).toBe(403)
    expect(
      (await h.call(people.peopleTeam, 'POST', '/writing-assessments', { ...input, timeLimitMinutes: 2 }))
        .status,
    ).toBe(400)
    const created = await h.call(people.peopleTeam, 'POST', '/writing-assessments', input)
    expect(created.status).toBe(201)
    const entry = writingAssessmentSchema.parse(created.body)
    expect(entry).toMatchObject({ title: input.title, check: 'pending', openings: [] })
    assessmentId = entry.id
  })

  it('checks the assessment with a strong and a weak answer before it is used', async () => {
    await h.recruiting.writing.settle()
    await h.recruiting.writing.checkPending()
    const list = writingAssessmentsListSchema.parse(
      (await h.call(people.manager, 'GET', '/writing-assessments')).body,
    )
    expect(list.assessments).toEqual([expect.objectContaining({ id: assessmentId, check: 'passed' })])
  })

  it('copies the assessment into the opening and brings back the one the agent wrote', async () => {
    expect((await setup()).writingAssessmentId).toBeNull()
    const chosen = await h.call(people.manager, 'PUT', `/openings/${openingId}/setup/writing-assessment`, {
      assessmentId,
    })
    expect(chosen.status).toBe(200)
    expect(openingSetupSchema.parse(chosen.body).writingAssessmentId).toBe(assessmentId)
    expect((await draftOf())?.assessment).toEqual({
      case: input.case,
      rubric: input.rubric,
      maxChars: input.maxChars,
      timeLimitMinutes: input.timeLimitMinutes,
    })

    const list = assessmentsListSchema.parse((await h.call(people.manager, 'GET', '/assessments')).body)
    expect(list.assessments).toEqual([
      expect.objectContaining({
        name: input.title,
        kind: 'library_writing',
        size: { unit: 'minutes', value: 25 },
        openings: ['SDR Júnior'],
        check: 'passed',
      }),
    ])
    const entry = writingAssessmentSchema.parse(
      (await h.call(people.manager, 'GET', `/writing-assessments/${assessmentId}`)).body,
    )
    expect(entry.openings).toEqual([{ id: openingId, title: 'SDR Júnior' }])

    await h.call(people.manager, 'PUT', `/openings/${openingId}/setup/writing-assessment`, {
      assessmentId: null,
    })
    expect((await setup()).writingAssessmentId).toBeNull()
    expect((await draftOf())?.assessment).toEqual(exampleDraft.assessment)
  })

  it('keeps the copy of an opening when the library entry changes or is archived', async () => {
    await h.call(people.manager, 'PUT', `/openings/${openingId}/setup/writing-assessment`, { assessmentId })
    await h.call(people.peopleTeam, 'PUT', `/writing-assessments/${assessmentId}`, {
      ...input,
      case: 'Outro caso.',
    })
    expect((await draftOf())?.assessment.case).toBe(input.case)
    expect(
      (await h.call(people.manager, 'POST', `/writing-assessments/${assessmentId}/archive`)).status,
    ).toBe(403)
    await h.call(people.peopleTeam, 'POST', `/writing-assessments/${assessmentId}/archive`)
    const list = writingAssessmentsListSchema.parse(
      (await h.call(people.manager, 'GET', '/writing-assessments')).body,
    )
    expect(list.assessments).toEqual([])
    expect((await draftOf())?.assessment.case).toBe(input.case)
    expect(
      (
        await h.call(people.manager, 'PUT', `/openings/${openingId}/setup/writing-assessment`, {
          assessmentId: null,
        })
      ).status,
    ).toBe(200)
    expect(
      (
        await h.call(people.manager, 'PUT', `/openings/${openingId}/setup/writing-assessment`, {
          assessmentId,
        })
      ).status,
    ).toBe(404)
  })

  it('does not let someone outside the opening choose its assessment', async () => {
    expect(
      (
        await h.call(people.peer, 'PUT', `/openings/${openingId}/setup/writing-assessment`, {
          assessmentId: null,
        })
      ).status,
    ).toBe(404)
  })
})
