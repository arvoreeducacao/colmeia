import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { ModelCall, ModelGateway } from '../agents/gateway.js'
import type { Person, Viewer } from '../core/types.js'
import { doorText } from '../slack/door.js'
import { audienceOf, editedAiSections, sectionsOf, slugify, suggestionsFrom } from './model.js'
import { PoliciesError, PoliciesService } from './service.js'
import { createPolicySlackHandler } from './slack.js'
import { createMemoryPolicyStore } from './store.js'

const person = (input: Partial<Person> = {}): Person => ({
  id: randomUUID(),
  name: 'Pessoa',
  preferredName: null,
  workEmail: `${randomUUID()}@example.com`,
  positionId: null,
  teamId: null,
  leaderId: null,
  status: 'active',
  startDate: '2024-01-10',
  endDate: null,
  ...input,
})

const travel = `Política de viagens da empresa.

## Reembolso

Guarde as notas e peça o reembolso em até 30 dias.

## Hospedagem

Hotel de até R$ 400 por noite.`

function setup(answers: Record<string, unknown> = {}) {
  const leader = person({ name: 'Lia Moura' })
  const member = person({ name: 'Caio Prado', leaderId: leader.id })
  const people = [leader, member, person({ name: 'Rui Saito', status: 'offboarded', endDate: '2025-01-01' })]
  const calls: ModelCall<unknown>[] = []
  const gateway: ModelGateway = {
    async generate<T>(call: ModelCall<T>): Promise<T> {
      calls.push(call as ModelCall<unknown>)
      return call.schema.parse(answers[call.feature]) as T
    },
    async *stream() {},
  }
  const direct = vi.fn(async () => undefined)
  const store = createMemoryPolicyStore(() => new Date('2026-12-17T12:00:00Z'))
  const service = new PoliciesService({
    core: {
      listPeople: async () => people,
      directReports: async (id: string) => people.filter((item) => item.leaderId === id),
    },
    store,
    gateway,
    slack: { userByEmail: async (email: string) => `U-${email}`, direct },
    baseUrl: 'https://colmeia.test',
    now: () => new Date('2026-12-17T12:00:00Z'),
  })
  const gente: Viewer = { personId: randomUUID(), roles: ['employee', 'people_team'] }
  const asLeader: Viewer = { personId: leader.id, roles: ['employee'] }
  const asMember: Viewer = { personId: member.id, roles: ['employee'] }
  return { service, store, calls, direct, gente, asLeader, asMember, people }
}

const answered = {
  'policies-answer': {
    answered: true,
    answer: 'Peça o reembolso em até 30 dias.',
    citations: [{ policy: 'politica-de-viagens', section: 'Reembolso' }],
    topic: 'reembolso de viagem',
    neutral: 'Qual o prazo para pedir reembolso de viagem?',
  },
  'policies-notice': { message: 'A política de viagens mudou.' },
}

describe('policies model', () => {
  it('splits a policy into sections and keeps the text before the first heading', () => {
    expect(sectionsOf(travel).map((section) => section.heading)).toEqual([
      'Introdução',
      'Reembolso',
      'Hospedagem',
    ])
    expect(slugify('Política de Viagens!')).toBe('politica-de-viagens')
  })

  it('sends a leaders policy only to active people who lead someone', () => {
    const leader = person()
    const people = [
      leader,
      person({ leaderId: leader.id }),
      person({ status: 'offboarded', endDate: '2025-01-01' }),
    ]
    expect(audienceOf('leaders', people, '2026-12-17').map((item) => item.id)).toEqual([leader.id])
    expect(audienceOf('everyone', people, '2026-12-17')).toHaveLength(2)
  })

  it('turns doubts from 3 or more people into suggestions for the people team', () => {
    const ask = (personId: string, topic: string, isAnswered: boolean) => ({
      personId,
      topic,
      answered: isAnswered,
      question: `Como funciona ${topic}?`,
      askedAt: '2026-12-10T10:00:00Z',
    })
    const suggestions = suggestionsFrom(
      [
        ask('a', 'Auxílio creche', false),
        ask('b', 'auxilio creche', false),
        ask('c', 'auxílio creche', false),
        ask('a', 'reembolso', true),
        ask('b', 'reembolso', true),
        ask('c', 'reembolso', true),
        ask('a', 'home office', true),
        ask('d', 'vale cultura', false),
        ask('a', 'licença paternidade', false),
        ask('b', 'licença paternidade', false),
      ],
      new Set(['vale cultura']),
      '2026-10-01T00:00:00Z',
    )
    expect(suggestions.map((item) => [item.topic.toLowerCase(), item.kind, item.people])).toEqual([
      ['auxílio creche', 'unanswered', 3],
      ['reembolso', 'repeated', 3],
    ])
  })

  it('keeps the AI mark only on sections nobody edited', () => {
    const previous = {
      version: 2,
      title: 'Viagens',
      audience: 'everyone' as const,
      body: `${travel}\n\n## Auxílio creche\n\nTexto da IA.`,
      aiSections: ['Auxílio creche'],
      savedAt: '',
      publishedAt: null,
    }
    expect(editedAiSections(previous, previous.body)).toEqual(['Auxílio creche'])
    expect(editedAiSections(previous, `${travel}\n\n## Auxílio creche\n\nTexto revisto.`)).toEqual([])
  })
})

describe('policies service', () => {
  it('answers nothing and calls no model while no policy is published', async () => {
    const { service, calls, gente, asMember } = setup(answered)
    await service.create(gente, { title: 'Política de viagens', audience: 'everyone', body: travel })
    expect(await service.ask(asMember, 'Como peço reembolso?', 'slack')).toEqual({ status: 'no_policies' })
    expect(calls).toHaveLength(0)
  })

  it('answers from the published policy, cites the section and keeps leaders policies away from others', async () => {
    const { service, gente, asMember, asLeader } = setup(answered)
    const travelPolicy = await service.create(gente, {
      title: 'Política de viagens',
      audience: 'everyone',
      body: travel,
    })
    const leaders = await service.create(gente, {
      title: 'Guia de lideranças',
      audience: 'leaders',
      body: '## Desligamento\n\nConverse com Gente antes.',
    })
    await service.publish(gente, travelPolicy.id)
    await service.publish(gente, leaders.id)
    expect((await service.readable(asMember)).map((item) => item.title)).toEqual(['Política de viagens'])
    expect((await service.readable(asLeader)).map((item) => item.title)).toHaveLength(2)
    const answer = await service.ask(asMember, 'Como peço reembolso?', 'web')
    expect(answer).toEqual({
      status: 'answered',
      text: 'Peça o reembolso em até 30 dias.',
      citations: [{ policyId: travelPolicy.id, title: 'Política de viagens', section: 'Reembolso' }],
    })
  })

  it('drafts an answer to a candidate only from policies everyone reads, and records no employee doubt', async () => {
    const { service, gente, calls } = setup({
      'policies-candidate-draft': {
        coverage: 'full',
        answer: 'A empresa paga hotel de até R$ 400 por noite.',
        gap: '',
        citations: [{ policy: 'politica-de-viagens', section: 'Hospedagem' }],
      },
    })
    expect(await service.draftForCandidate('Como é a hospedagem nas viagens?')).toBeNull()
    expect(calls).toHaveLength(0)
    const travelPolicy = await service.create(gente, {
      title: 'Política de viagens',
      audience: 'everyone',
      body: travel,
    })
    const leaders = await service.create(gente, {
      title: 'Guia de lideranças',
      audience: 'leaders',
      body: '## Desligamento\n\nConverse com Gente antes.',
    })
    await service.publish(gente, travelPolicy.id)
    await service.publish(gente, leaders.id)
    expect(await service.draftForCandidate('Como é a hospedagem nas viagens?')).toEqual({
      answer: 'A empresa paga hotel de até R$ 400 por noite.',
      gap: null,
      sources: [{ policyId: travelPolicy.id, title: 'Política de viagens', section: 'Hospedagem' }],
    })
    const prompt = calls.find((call) => call.feature === 'policies-candidate-draft')?.prompt ?? ''
    expect(prompt).toContain('Hotel de até R$ 400 por noite.')
    expect(prompt).not.toContain('Converse com Gente antes.')
    expect((await service.board(gente)).suggestions).toEqual([])
  })

  it('drafts nothing for a candidate when the cited section does not exist', async () => {
    const { service, gente } = setup({
      'policies-candidate-draft': {
        coverage: 'full',
        answer: 'Você recebe R$ 500.',
        gap: '',
        citations: [{ policy: 'politica-de-viagens', section: 'Auxílio creche' }],
      },
    })
    const created = await service.create(gente, {
      title: 'Política de viagens',
      audience: 'everyone',
      body: travel,
    })
    await service.publish(gente, created.id)
    expect(await service.draftForCandidate('Tem auxílio creche?')).toBeNull()
  })

  it('tells the people team what the policies leave out when they answer only part of the question', async () => {
    const { service, gente, calls } = setup({
      'policies-candidate-draft': {
        coverage: 'partial',
        answer: 'A empresa paga hotel de até R$ 400 por noite.',
        gap: ' A política não fala de passagem aérea. ',
        citations: [{ policy: 'politica-de-viagens', section: 'Hospedagem' }],
      },
    })
    const created = await service.create(gente, {
      title: 'Política de viagens',
      audience: 'everyone',
      body: travel,
    })
    await service.publish(gente, created.id)
    expect(await service.draftForCandidate('Como são hotel e passagem?')).toEqual(
      expect.objectContaining({
        answer: 'A empresa paga hotel de até R$ 400 por noite.',
        gap: 'A política não fala de passagem aérea.',
      }),
    )
    const system = calls.find((call) => call.feature === 'policies-candidate-draft')?.system ?? ''
    expect(system).toContain('addressed to the candidate')
    expect(system).toContain('never mention policies')
  })

  it('says it does not know when the citation does not exist and tells the people team', async () => {
    const { service, gente, asMember, asLeader } = setup({
      ...answered,
      'policies-answer': {
        answered: true,
        answer: 'Você recebe R$ 500.',
        citations: [{ policy: 'politica-de-viagens', section: 'Auxílio creche' }],
        topic: 'auxílio creche',
        neutral: 'A empresa oferece auxílio creche?',
      },
    })
    const created = await service.create(gente, {
      title: 'Política de viagens',
      audience: 'everyone',
      body: travel,
    })
    await service.publish(gente, created.id)
    const answer = await service.ask(asMember, 'Meu filho Pedro tem 2 anos, tem auxílio creche?', 'slack')
    expect(answer.status).toBe('unknown')
    expect((await service.board(gente)).suggestions).toEqual([])
    await service.ask(asLeader, 'Tem auxílio creche?', 'web')
    await service.ask(gente, 'Tem auxílio creche?', 'web')
    const board = await service.board(gente)
    expect(board.suggestions).toEqual([
      expect.objectContaining({
        topic: 'auxílio creche',
        kind: 'unanswered',
        people: 3,
        examples: ['A empresa oferece auxílio creche?'],
      }),
    ])
  })

  it('drafts a notice on publish and sends it only after the people team approves', async () => {
    const { service, gente, direct, asMember } = setup(answered)
    const created = await service.create(gente, {
      title: 'Política de viagens',
      audience: 'everyone',
      body: travel,
    })
    const { notice } = await service.publish(gente, created.id)
    expect(notice).toEqual(expect.objectContaining({ status: 'proposed', recipients: 2 }))
    expect(notice?.message).toBe('A política de viagens mudou.')
    expect(direct).not.toHaveBeenCalled()
    await expect(service.approveNotice(asMember, notice?.id ?? '')).rejects.toBeInstanceOf(PoliciesError)
    const sent = await service.approveNotice(gente, notice?.id ?? '', 'Texto revisto pela Gente.')
    expect(sent).toEqual(expect.objectContaining({ status: 'sent', sent: 2, edited: true }))
    expect(direct).toHaveBeenCalledTimes(2)
    expect(direct).toHaveBeenCalledWith(expect.any(String), {
      text: `Texto revisto pela Gente.\n\n<https://colmeia.test/me/policies?policy=${created.id}|Leia a versão completa>`,
    })
    await expect(service.approveNotice(gente, notice?.id ?? '')).rejects.toBeInstanceOf(PoliciesError)
  })

  it('brings a dismissed notice back with undo', async () => {
    const { service, gente } = setup(answered)
    const created = await service.create(gente, {
      title: 'Política de viagens',
      audience: 'everyone',
      body: travel,
    })
    const { notice } = await service.publish(gente, created.id)
    await service.dismissNotice(gente, notice?.id ?? '')
    expect((await service.undoNotice(gente, notice?.id ?? '')).status).toBe('proposed')
  })

  it('writes a draft section from a suggestion, marked as written by the AI, without publishing it', async () => {
    const { service, gente, asMember } = setup({
      ...answered,
      'policies-answer': {
        answered: false,
        answer: '',
        citations: [],
        topic: 'auxílio creche',
        neutral: 'A empresa oferece auxílio creche?',
      },
      'policies-section': {
        policy: 'politica-de-viagens',
        newPolicyTitle: '',
        heading: 'Auxílio creche',
        text: 'Quem tem filhos até 6 anos recebe [valor a definir] por mês.',
      },
    })
    const created = await service.create(gente, {
      title: 'Política de viagens',
      audience: 'everyone',
      body: travel,
    })
    await service.publish(gente, created.id)
    await service.ask(asMember, 'Tem auxílio creche?', 'web')
    const summary = await service.draftFromSuggestion(gente, 'auxílio creche')
    expect(summary).toEqual(expect.objectContaining({ published: 1, draft: 2, aiDraft: true }))
    await expect(service.publish(gente, created.id)).rejects.toMatchObject({ code: 'invalid_state' })
    expect((await service.board(gente)).suggestions).toEqual([])
    const { version } = await service.version(gente, created.id)
    expect(version.aiSections).toEqual(['Auxílio creche'])
    expect((await service.readable(asMember))[0]?.body).not.toContain('Auxílio creche')
  })

  it('keeps the board away from people outside the people team', async () => {
    const { service, asLeader } = setup()
    await expect(service.board(asLeader)).rejects.toMatchObject({ code: 'forbidden' })
  })
})

describe('policies in the Slack door', () => {
  it('keeps the old answer while no policy is published and cites the source once one is', async () => {
    const { service, gente, asMember } = setup(answered)
    const handler = createPolicySlackHandler(service, 'benefit', 'https://colmeia.test')
    const before = await handler.start(asMember, 'Como peço reembolso?')
    expect(before.messages).toEqual([{ text: doorText.notYet('benefit') }])
    expect(before.forget).toBe(true)
    const created = await service.create(gente, {
      title: 'Política de viagens',
      audience: 'everyone',
      body: travel,
    })
    await service.publish(gente, created.id)
    const after = await handler.start(asMember, 'Como peço reembolso?')
    expect(after.messages[0]?.text).toContain(
      `<https://colmeia.test/me/policies?policy=${created.id}|Política de viagens> › Reembolso`,
    )
  })
})
