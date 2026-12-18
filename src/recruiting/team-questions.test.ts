import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { applicationSchema, openingsListSchema } from '../../web/src/features/recruiting/api/schemas.js'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { openTeamQuestions, teamQuestionsOf } from './conversation.js'
import { teamQuestionRule } from './prompts.js'
import { candidate, createHarness, type Harness } from './test-harness.js'
import type { ApplicationEvent } from './types.js'

const event = (id: string, type: string, data: Record<string, unknown>): ApplicationEvent => ({
  id,
  applicationId: 'a',
  type,
  actorId: null,
  summary: type,
  data,
  occurredAt: '2026-12-17T12:00:00.000Z',
})

describe('team questions', () => {
  it('pairs each question with its answer and keeps the open ones', () => {
    const events = [
      event('q1', 'team_question', { question: 'Quantas viagens?' }),
      event('q2', 'team_question', { question: 'Tem vale-refeição?' }),
      event('r1', 'team_answer', { questionId: 'q1', answer: 'Uma por mês.' }),
      event('x', 'moved', {}),
    ]
    expect(teamQuestionsOf(events)).toEqual([
      { id: 'q1', question: 'Quantas viagens?', at: '2026-12-17T12:00:00.000Z', answer: 'Uma por mês.' },
      { id: 'q2', question: 'Tem vale-refeição?', at: '2026-12-17T12:00:00.000Z', answer: null },
    ])
    expect(openTeamQuestions(events).map((q) => q.id)).toEqual(['q2'])
  })
})

describe.skipIf(!testDatabaseUrl)('a question the agent leaves for the people team', () => {
  let h: Harness
  let opening: { id: string; slug: string }
  let camila: string

  const conversationPrompts = () =>
    h.gateway.calls.filter((c) => c.feature === 'recruiting.conversation').map((c) => c.prompt)
  const page = async (viewer: string) =>
    applicationSchema.parse((await h.call(viewer, 'GET', `/applications/${camila}`)).body)
  const nowOf = async () =>
    openingsListSchema
      .parse((await h.call(people.peopleTeam, 'GET', '/openings?status=open')).body)
      .openings.find((o) => o.id === opening.id)?.now

  beforeAll(async () => {
    h = await createHarness()
    opening = await h.openOpening()
    await h.apply(opening.slug, candidate('Camila Souza', 'camila@example.com'))
    camila = await h.applicationIdOf('camila@example.com')
    await h.recruiting.screening.screenPending()
    await h.recruiting.conversation.receiveMessage(camila, {
      channel: 'whatsapp',
      body: 'Quantas viagens por mês?',
    })
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('records the question, asks the agent not to repeat it, and tells the people team', async () => {
    expect(conversationPrompts().at(-1)).toContain(teamQuestionRule)
    const asked = (await page(people.peopleTeam)).teamQuestions
    expect(asked).toEqual([
      {
        id: expect.any(String),
        question: 'Quantas viagens por mês a vaga tem?',
        at: expect.any(String),
        answer: null,
      },
    ])
    expect((await page(people.manager)).teamQuestions).toEqual([])
    expect(await nowOf()).toEqual({
      kind: 'waiting_on_you',
      summary: '1 pergunta de candidato espera resposta',
    })
    await h.recruiting.conversation.receiveMessage(camila, { channel: 'whatsapp', body: 'Oi, e aí?' })
    expect(conversationPrompts().at(-1)).toContain('- Quantas viagens por mês a vaga tem?')
  })

  it('takes the answer from the people team, relays it and keeps it for the next candidates', async () => {
    const [question] = (await page(people.peopleTeam)).teamQuestions
    const path = `/applications/${camila}/team-questions/${question?.id}/answer`
    expect((await h.call(people.manager, 'POST', path, { answer: 'Uma por mês.' })).status).toBe(403)
    const sent = h.messenger.sent.length
    expect(
      (await h.call(people.peopleTeam, 'POST', path, { answer: 'Uma viagem por mês, paga pela empresa.' }))
        .status,
    ).toBe(200)
    expect(h.messenger.sent.length).toBe(sent + 1)
    expect(conversationPrompts().at(-1)).toContain(
      'The people team answered the question the candidate left for them ("Quantas viagens por mês a vaga tem?"): Uma viagem por mês, paga pela empresa.',
    )
    expect(conversationPrompts().at(-1)).toContain('without adding any fact they did not write')
    expect(conversationPrompts().at(-1)).toContain(
      'When a candidate asks "Quantas viagens por mês a vaga tem?", the people team answers: Uma viagem por mês, paga pela empresa.',
    )
    expect((await page(people.peopleTeam)).teamQuestions[0]?.answer).toBe(
      'Uma viagem por mês, paga pela empresa.',
    )
    expect((await h.call(people.peopleTeam, 'POST', path, { answer: 'De novo.' })).status).toBe(409)
    expect(await nowOf()).not.toEqual({
      kind: 'waiting_on_you',
      summary: '1 pergunta de candidato espera resposta',
    })
    expect(
      (
        await h.call(
          people.peopleTeam,
          'POST',
          `/applications/${camila}/team-questions/00000000-0000-4000-8000-000000000999/answer`,
          { answer: 'Uma por mês.' },
        )
      ).status,
    ).toBe(404)
  })
})
