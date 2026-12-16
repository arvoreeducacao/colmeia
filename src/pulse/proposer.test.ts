import { describe, expect, it } from 'vitest'
import type { AgentActionLog } from '../agents/actions.js'
import { createFakeGateway } from '../agents/fake-gateway.js'
import { MAX_PULSE_QUESTIONS, starterQuestions } from './model.js'
import { fitProposal, modelProposal, proposeSurvey, uniqueKey, writeQuestion } from './proposer.js'

const recorded: { action: string; input: unknown; output: unknown }[] = []
const actions = {
  record: async (entry: { action: string; input: unknown; output: unknown }) => {
    recorded.push({ action: entry.action, input: entry.input, output: entry.output })
    return entry
  },
} as unknown as AgentActionLog

const rated = (key: string, text: string, kind: 'scale' | 'nps' | 'open' = 'scale') => ({ key, kind, text })

const agentProposal = {
  kind: 'survey' as const,
  kindReason: 'A reorganização mexeu em vários temas ao mesmo tempo.',
  name: 'Clima do 2º semestre',
  objective: 'Entender como o time chega ao fim do ano depois da reorganização.',
  themes: [
    {
      topic: 'Liderança',
      reason: 'A reorganização trocou a liderança de três times.',
      questions: [
        rated('leader_support', 'Minha liderança me apoia quando eu preciso.'),
        rated('Leader Clarity!', 'Sei o que minha liderança espera de mim.'),
        rated('recommend', 'De 0 a 10, quanto você recomendaria trabalhar aqui?', 'nps'),
      ],
    },
    {
      topic: 'Carga de trabalho',
      reason: 'O fim do ano concentra entregas.',
      questions: [
        rated('workload', 'Minha carga de trabalho é sustentável.'),
        rated('workload', 'Consigo terminar o dia sem levar trabalho para casa.'),
        rated('another_nps', 'De 0 a 10, quanto você indicaria a empresa?', 'nps'),
        rated('stray_open', 'O que pesa mais?', 'open'),
      ],
    },
  ],
  closing: [
    { key: 'keep', text: 'O que a empresa deve manter?' },
    { key: 'change', text: 'O que você mudaria primeiro?' },
    { key: 'extra', text: 'Mais alguma coisa?' },
  ],
  audience: { areas: [] as string[], reason: 'a pesquisa é sobre a empresa inteira' },
}

const areas = [
  { id: 'sales', name: 'Vendas', parentId: null },
  { id: 'renewals', name: 'Renovação', parentId: 'sales' },
  { id: 'tech', name: 'Tecnologia', parentId: null },
]

describe('the survey proposal', () => {
  it('keeps unique keys, one nps, no open question inside a theme and at most two closing questions', () => {
    const proposal = fitProposal(null, agentProposal)
    const keys = [...proposal.themes.flatMap((theme) => theme.questions), ...proposal.closing].map(
      (question) => question.key,
    )
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys.every((key) => /^[a-z][a-z0-9_]{0,39}$/.test(key))).toBe(true)
    expect(proposal.themes.map((theme) => theme.questions.map((question) => question.kind))).toEqual([
      ['scale', 'scale', 'nps'],
      ['scale', 'scale'],
    ])
    expect(proposal.themes[0]?.questions[1]?.key).toBe('sei_o_que_minha_lideranca_espera')
    expect(proposal.themes[1]?.questions[1]?.key).toBe('workload_2')
    expect(proposal.closing.map((question) => question.key)).toEqual(['keep', 'change'])
    expect(proposal.themes[0]?.questions[0]?.topic).toBe('Liderança')
    expect(proposal.source).toBe('agent')
    expect(proposal.kindReason).toBe('A reorganização mexeu em vários temas ao mesmo tempo.')
  })

  it('suggests the whole company or the named areas, with the reason, and drops names it does not know', () => {
    const everyone = fitProposal(null, agentProposal, areas)
    expect(everyone.teamIds).toBeNull()
    expect(everyone.audienceReason).toBe('a pesquisa é sobre a empresa inteira')
    const some = fitProposal(
      null,
      {
        ...agentProposal,
        audience: {
          areas: ['vendas', 'Renovação', 'Tecnologia'],
          reason: 'o objetivo fala dos times de venda e de produto',
        },
      },
      areas,
    )
    expect(some.teamIds).toEqual(['sales', 'tech'])
    expect(some.audienceReason).toBe('o objetivo fala dos times de venda e de produto')
    const unknown = fitProposal(
      null,
      { ...agentProposal, audience: { areas: ['Marte'], reason: 'x' } },
      areas,
    )
    expect(unknown).toMatchObject({ teamIds: null, audienceReason: null })
    expect(modelProposal('pulse', null)).toMatchObject({ teamIds: null, audienceReason: null })
  })

  it('lets the agent choose the kind only when the people team did not', () => {
    expect(fitProposal(null, { ...agentProposal, kind: 'pulse' }).kind).toBe('pulse')
    const chosen = fitProposal('survey', { ...agentProposal, kind: 'pulse' })
    expect(chosen.kind).toBe('survey')
    expect(chosen.kindReason).toBeNull()
  })

  it('cuts a pulse to five questions, with one open question at the end and no nps', () => {
    const proposal = fitProposal('pulse', agentProposal)
    const questions = [...proposal.themes.flatMap((theme) => theme.questions), ...proposal.closing]
    expect(questions).toHaveLength(MAX_PULSE_QUESTIONS)
    expect(questions.some((question) => question.kind === 'nps')).toBe(false)
    expect(proposal.closing).toHaveLength(1)
  })

  it('falls back to the starter set grouped by topic, with the open questions at the end', () => {
    const proposal = modelProposal('survey', null)
    expect(proposal.source).toBe('model')
    expect(proposal.themes.map((theme) => theme.topic)).toContain('Liderança')
    expect(proposal.closing.map((question) => question.key)).toEqual(['keep', 'change'])
    const count =
      proposal.themes.reduce((sum, theme) => sum + theme.questions.length, 0) + proposal.closing.length
    expect(count).toBe(starterQuestions.survey.length)
  })

  it('sends the objective and the starter library as data and logs counts, never the text', async () => {
    recorded.length = 0
    const gateway = createFakeGateway({ 'pulse.propose_survey': agentProposal })
    const proposal = await proposeSurvey(gateway, actions, {
      kind: 'survey',
      objective: 'Entender o fim de ano',
      requestedBy: 'person-1',
      areas,
    })
    expect(proposal.name).toBe('Clima do 2º semestre')
    expect(gateway.calls[0]?.prompt).toContain('<areas>\n- Vendas\n  - Renovação\n- Tecnologia\n</areas>')
    expect(gateway.calls[0]?.prompt).toContain('<objective>Entender o fim de ano</objective>')
    expect(gateway.calls[0]?.prompt).toContain('key="leader_support"')
    expect(recorded).toEqual([
      {
        action: 'propose_survey',
        input: { kind: 'survey', objectiveLength: 21, areas: 3 },
        output: { kind: 'survey', themes: 2, questions: 10, areas: 0 },
      },
    ])
  })
})

describe('one question from the agent', () => {
  const existing = [
    {
      key: 'enps',
      kind: 'nps' as const,
      topic: 'Recomendação',
      text: 'De 0 a 10, quanto você recomendaria?',
    },
    {
      key: 'workload',
      kind: 'scale' as const,
      topic: 'Carga de trabalho',
      text: 'Minha carga é sustentável.',
    },
  ]

  it('rewrites a question in its topic with a key that does not repeat', async () => {
    const gateway = createFakeGateway({
      'pulse.write_question': { kind: 'scale', text: 'Minha carga de trabalho cabe no meu horário.' },
    })
    const question = await writeQuestion(gateway, actions, {
      kind: 'survey',
      objective: null,
      topic: 'Carga de trabalho',
      current: 'Minha carga é sustentável.',
      instruction: 'mais direta',
      existing,
      requestedBy: 'person-1',
    })
    expect(question).toEqual({
      key: 'minha_carga_de_trabalho_cabe_no',
      kind: 'scale',
      topic: 'Carga de trabalho',
      text: 'Minha carga de trabalho cabe no meu horário.',
    })
    expect(gateway.calls[0]?.prompt).toContain('<instruction>mais direta</instruction>')
  })

  it('never adds a second nps question', async () => {
    const gateway = createFakeGateway({
      'pulse.write_question': { kind: 'nps', text: 'De 0 a 10, quanto você indicaria a empresa?' },
    })
    const question = await writeQuestion(gateway, actions, {
      kind: 'survey',
      objective: null,
      topic: 'Recomendação',
      current: null,
      instruction: null,
      existing,
      requestedBy: 'person-1',
    })
    expect(question.kind).toBe('scale')
  })

  it('makes a key from the text when the wanted one is taken or invalid', () => {
    const taken = new Set(['growth'])
    expect(uniqueKey('growth', 'Vejo como crescer', taken)).toBe('growth_2')
    expect(uniqueKey('', '5 coisas que mudam', taken)).toBe('q_5_coisas_que_mudam')
  })
})
