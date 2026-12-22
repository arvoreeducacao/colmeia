import type {
  CallBoardRow,
  CallExerciseEntry,
  Coaching,
  OpeningCallPlan,
  Scenario,
  TeamAverages,
  TrialCall,
  TrialCalls,
  TrialExercise,
} from './schemas.js'

const uuid = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`

export const exampleSalesCallIds = {
  discountScenario: uuid(0x701),
  busyScenario: uuid(0x702),
  callbackScenario: uuid(0x703),
  discountTrial: uuid(0x601),
  busyTrial: uuid(0x602),
  discountFirstCall: uuid(0x801),
  discountSecondCall: uuid(0x802),
  busyCall: uuid(0x803),
}

export function buildExampleScenarios(): Scenario[] {
  return [
    {
      id: exampleSalesCallIds.discountScenario,
      title: 'Diretora que pede desconto',
      kind: 'objection',
      difficulty: 'hard',
      personaName: 'Sônia',
      personaRole: 'diretora',
      schoolName: 'Escola Horizonte',
      persona: {
        greeting: 'Escola Horizonte, bom dia.',
        manner: 'Educada, mas firme. Fala pouco e espera que a pessoa vá direto ao ponto.',
        facts: ['A escola tem 380 alunos do 1º ao 9º ano.', 'O orçamento de 2027 fecha em dezembro.'],
        objections: ['O orçamento de 2027 está fechado.', 'A decisão é da mantenedora.'],
        acceptance: 'a pessoa propõe começar com uma série e marca uma conversa com a mantenedora',
      },
      briefing: [
        'A escola recebeu a proposta na semana passada e não respondeu.',
        'Você fala com a diretora, que não assina sozinha.',
      ],
      objective: 'Marcar uma conversa com quem decide, com data',
      scorecard: [
        'Abriu com contexto?',
        'Contornou o preço sem dar desconto?',
        'Descobriu quem decide?',
        'Marcou o próximo passo com data?',
      ],
      evalPrompt: null,
      voiceId: null,
      estimatedMinutes: 7,
      status: 'active',
    },
    {
      id: exampleSalesCallIds.busyScenario,
      title: 'Coordenadora sem tempo',
      kind: 'cold_call',
      difficulty: 'medium',
      personaName: 'Lúcia',
      personaRole: 'coordenadora pedagógica',
      schoolName: 'Colégio Vale Verde',
      persona: {
        manner: 'Apressada. Atende entre uma aula e outra.',
        facts: ['Usa livros impressos na biblioteca.'],
        objections: ['Agora não tenho tempo.'],
        acceptance: 'a pessoa pede só dois minutos e oferece um horário curto na semana',
      },
      briefing: ['Primeira ligação para esta escola.'],
      objective: 'Marcar um retorno de 15 minutos',
      scorecard: ['Foi direto ao ponto?', 'Marcou retorno?'],
      evalPrompt: null,
      voiceId: null,
      estimatedMinutes: 4,
      status: 'active',
    },
    {
      id: exampleSalesCallIds.callbackScenario,
      title: 'Retorno depois da demonstração',
      kind: 'callback',
      difficulty: 'easy',
      personaName: 'Rafael',
      personaRole: 'diretor administrativo',
      schoolName: 'Instituto Ponte Nova',
      persona: {
        manner: 'Simpático e curioso. Gosta de números.',
        facts: ['Viu a demonstração na terça.'],
        objections: [],
        acceptance: 'a pessoa responde quanto custa por aluno e propõe a assinatura',
      },
      briefing: ['O diretor pediu para você ligar depois da demonstração.'],
      objective: 'Combinar o envio do contrato',
      scorecard: ['Retomou a demonstração?', 'Combinou o envio do contrato?'],
      evalPrompt: null,
      voiceId: null,
      estimatedMinutes: 5,
      status: 'active',
    },
  ]
}

const discountTranscript = [
  '[00:04] Contato: Escola Horizonte, bom dia.',
  '[00:07] Candidato: Bom dia, Sônia! Aqui é a Marina, da Árvore. Você recebeu nossa proposta semana passada?',
  '[00:15] Contato: Recebi, mas o orçamento de 2027 está fechado.',
  '[00:21] Candidato: Entendo. E se a gente começasse só com o 5º ano, dentro do que já está previsto?',
  '[00:34] Contato: Quanto ficaria?',
  '[00:38] Candidato: Te mando por e-mail ainda hoje.',
  '[00:44] Contato: Pode ser. Mas a decisão é da mantenedora.',
  '[00:50] Candidato: Consigo 15 minutos com ela e com você na terça?',
  '[00:58] Contato: Terça às 10h pode ser.',
].join('\n')

const discountCoaching: Coaching = {
  strengths: [
    'Propôs começar com uma série em vez de dar desconto [00:21].',
    'Pediu a conversa com a mantenedora com dia marcado [00:50].',
  ],
  improvements: ['Poderia ter dito o valor na hora em vez de deixar para o e-mail [00:38].'],
  missed: [],
  score: 8.6,
  scorecard: [
    {
      question: 'Abriu com contexto?',
      score: 9,
      justification: 'Retomou a proposta logo de início [00:07].',
    },
    {
      question: 'Contornou o preço sem dar desconto?',
      score: 10,
      justification: 'Ofereceu começar com o 5º ano [00:21].',
    },
    {
      question: 'Descobriu quem decide?',
      score: 9,
      justification: 'Entendeu que a mantenedora decide [00:50].',
    },
    {
      question: 'Marcou o próximo passo com data?',
      score: 6,
      justification: 'Marcou a terça, mas deixou o valor para depois [00:38].',
    },
  ],
  objective: {
    outcome: 'met',
    headline: 'Reunião com a mantenedora marcada',
    explanation: 'A diretora aceitou a conversa de terça às 10h com a mantenedora.',
  },
}

const busyTranscript = [
  '[00:03] Contato: Colégio Vale Verde, Lúcia falando.',
  '[00:06] Candidato: Oi, Lúcia, aqui é a Marina, da Árvore. Você tem dois minutos?',
  '[00:10] Contato: Agora não tenho tempo, estou entrando em sala.',
  '[00:14] Candidato: Claro. Posso te ligar quinta às 14h, por 15 minutos?',
  '[00:20] Contato: Quinta às 14h dá.',
].join('\n')

const busyCoaching: Coaching = {
  strengths: ['Respeitou a pressa e propôs um horário curto [00:14].'],
  improvements: ['Poderia ter dito em uma frase por que ligou [00:06].'],
  missed: [],
  score: 8.4,
  scorecard: [
    {
      question: 'Foi direto ao ponto?',
      score: 9,
      justification: 'Pediu dois minutos logo no começo [00:06].',
    },
    { question: 'Marcou retorno?', score: 8, justification: 'Marcou quinta às 14h [00:14].' },
  ],
  objective: {
    outcome: 'met',
    headline: 'Retorno marcado para quinta',
    explanation: 'A coordenadora aceitou a ligação de quinta às 14h.',
  },
}

const at = (now: Date, minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000).toISOString()

function call(
  now: Date,
  fields: Pick<TrialCall, 'id' | 'trialId' | 'step' | 'scenarioId' | 'status'> &
    Partial<Pick<TrialCall, 'coaching' | 'score' | 'durationSeconds' | 'error' | 'transcript'>> & {
      minutesAgo: number
    },
): TrialCall {
  const { minutesAgo, ...rest } = fields
  const startedAt = at(now, minutesAgo)
  const finishedAt = at(now, minutesAgo - (fields.durationSeconds ?? 60) / 60)
  return {
    conversationId: `conversation-${fields.id.slice(-3)}`,
    coaching: null,
    score: null,
    durationSeconds: null,
    error: null,
    transcript: null,
    firstTurnAt: startedAt,
    lastTurnAt: finishedAt,
    finishedAt,
    startedAt,
    ...rest,
  }
}

export function buildExampleTrialCalls(now: Date): Record<string, TrialCalls> {
  const ids = exampleSalesCallIds
  return {
    [ids.discountTrial]: {
      steps: [
        {
          step: 1,
          title: 'Diretora que pede desconto',
          status: 'done',
          calls: [
            call(now, {
              id: ids.discountFirstCall,
              trialId: ids.discountTrial,
              step: 1,
              scenarioId: ids.discountScenario,
              status: 'failed',
              durationSeconds: 12,
              error: 'short_transcript',
              transcript: '[00:04] Contato: Escola Horizonte, bom dia.',
              minutesAgo: 60 * 20,
            }),
            call(now, {
              id: ids.discountSecondCall,
              trialId: ids.discountTrial,
              step: 1,
              scenarioId: ids.discountScenario,
              status: 'done',
              coaching: discountCoaching,
              score: 8.6,
              durationSeconds: 400,
              transcript: discountTranscript,
              minutesAgo: 60 * 19,
            }),
          ],
        },
      ],
    },
    [ids.busyTrial]: {
      steps: [
        {
          step: 1,
          title: 'Coordenadora sem tempo',
          status: 'done',
          calls: [
            call(now, {
              id: ids.busyCall,
              trialId: ids.busyTrial,
              step: 1,
              scenarioId: ids.busyScenario,
              status: 'done',
              coaching: busyCoaching,
              score: 8.4,
              durationSeconds: 215,
              transcript: busyTranscript,
              minutesAgo: 60 * 18,
            }),
          ],
        },
      ],
    },
  }
}

export const exampleTrialExercise: TrialExercise = {
  title: 'Contato errado',
  objective: 'Quando a escola passa outro contato, a IA pede a pessoa que decide.',
  base: 'Siga com quem respondeu.\nMarque a reunião com essa pessoa.',
  tests: [
    {
      id: uuid(0x851),
      testNo: 1,
      linesAdded: 1,
      linesRemoved: 1,
      status: 'done',
      score: 5.5,
      deliveredAt: null,
      content: 'Pergunte quem cuida do assunto.\nMarque a reunião com essa pessoa.',
      result: { targetsDone: 0, targets: 1, controlsKept: 1, controls: 1, cases: [] },
    },
    {
      id: uuid(0x852),
      testNo: 2,
      linesAdded: 1,
      linesRemoved: 1,
      status: 'done',
      score: 8.5,
      deliveredAt: '2026-12-15T15:20:00.000Z',
      content: 'Se a escola indicar outra pessoa, peça o contato dela.\nMarque a reunião com essa pessoa.',
      result: {
        targetsDone: 1,
        targets: 1,
        controlsKept: 1,
        controls: 1,
        cases: [
          {
            caseId: 'a',
            kind: 'target',
            label: 'Indicou a coordenadora',
            outcome: 'done',
            replies: ['Obrigado! Você me passa o contato da coordenadora?'],
            reasons: ['Pediu o contato de quem decide.'],
          },
          {
            caseId: 'b',
            kind: 'control',
            label: 'Pediu horário',
            outcome: 'kept',
            replies: ['Combinado, terça às 10h.'],
            reasons: ['Confirmou o horário como antes.'],
          },
        ],
      },
    },
  ],
}

export function buildExampleCallBoard(now: Date): CallBoardRow[] {
  const ids = exampleSalesCallIds
  const row = (
    n: number,
    fields: Partial<CallBoardRow> & Pick<CallBoardRow, 'candidateName' | 'state'>,
  ): CallBoardRow => ({
    trialId: uuid(0x610 + n),
    applicationId: uuid(0x301 + n),
    openingId: uuid(0x201),
    openingTitle: 'SDR Leitura',
    minScore: 7,
    source: 'LinkedIn',
    invitedAt: at(now, 60 * 24 * (n + 1)),
    expiresAt: at(now, -60 * 24 * 5),
    completedAt: null,
    calls: [
      { title: 'Diretora que pede desconto', score: null, durationSeconds: null },
      { title: 'Coordenadora sem tempo', score: null, durationSeconds: null },
    ],
    exercise: { score: null, delivered: false },
    stepsDone: 0,
    steps: 3,
    score: null,
    rank: null,
    ranked: 2,
    decision: 'open',
    inviteDays: 7,
    ...fields,
  })
  const calls = (first: number, second: number | null) => [
    { title: 'Diretora que pede desconto', score: first, durationSeconds: 400 },
    { title: 'Coordenadora sem tempo', score: second, durationSeconds: second === null ? null : 215 },
  ]
  return [
    row(0, {
      trialId: ids.discountTrial,
      candidateName: 'Marina Alves',
      state: 'done',
      completedAt: at(now, 60 * 18),
      calls: calls(8.6, 8.4),
      exercise: { score: 8.5, delivered: true },
      stepsDone: 3,
      score: 8.5,
      rank: 1,
    }),
    row(1, {
      candidateName: 'Igor Lemos',
      state: 'done',
      completedAt: at(now, 60 * 30),
      calls: calls(6.1, 5.4),
      exercise: { score: 6, delivered: true },
      stepsDone: 3,
      score: 5.8,
      rank: 2,
      decision: 'rejected',
    }),
    row(3, { candidateName: 'Caio Prado', state: 'in_progress', calls: calls(7, null), stepsDone: 1 }),
    row(4, { candidateName: 'Helena Dias', state: 'invited', source: 'indicação' }),
    row(5, { candidateName: 'Bruno Reis', state: 'expired', expiresAt: at(now, 60 * 20) }),
  ]
}

export function buildExampleCallExercises(): CallExerciseEntry[] {
  return [
    {
      id: uuid(0x861),
      status: 'active',
      title: 'Contato errado',
      objective: 'Quando a escola passa outro contato, a IA pede a pessoa que decide.',
      instructions: 'Mude só a parte de contatos. O resto das instruções fica como está.',
      sectionTitle: null,
      baseContent: 'Siga com quem respondeu.\nMarque a reunião com essa pessoa.',
      cases: [
        {
          id: 'case-1',
          kind: 'target',
          label: 'Indicou a coordenadora',
          summary: 'Indicou a coordenadora',
          wrong: 'A IA seguiu com a secretária.',
          history: [{ speaker: 'lead', text: 'Quem cuida disso é a coordenadora.' }],
          reference: 'Ótimo, posso te contar mais sobre a plataforma?',
        },
        {
          id: 'case-2',
          kind: 'control',
          label: 'Pediu horário',
          summary: 'Pediu horário',
          wrong: null,
          history: [{ speaker: 'lead', text: 'Pode ser terça às 10h?' }],
          reference: 'Combinado, terça às 10h.',
        },
      ],
    },
  ]
}

export function buildExampleCallPlans(): OpeningCallPlan[] {
  const ids = exampleSalesCallIds
  return [
    {
      openingId: uuid(0x201),
      title: 'SDR Leitura',
      plan: {
        scenarioIds: [ids.discountScenario, ids.busyScenario],
        exerciseId: uuid(0x861),
        pitch: 'Uma plataforma de leitura digital para escolas, com livros e acompanhamento por turma.',
        inviteDays: 5,
      },
    },
    { openingId: uuid(0x202), title: 'Inside Sales', plan: null },
  ]
}

export const exampleTeamAverages: TeamAverages = {
  available: true,
  scenarios: [
    {
      title: 'Diretora que pede desconto',
      overall: { average: 7.2, people: 8 },
      criteria: [
        { question: 'Abriu com contexto?', average: 7.8, people: 8 },
        { question: 'Contornou o preço sem dar desconto?', average: 6.4, people: 8 },
        { question: 'Descobriu quem decide?', average: 6.9, people: 7 },
      ],
    },
    { title: 'Coordenadora sem tempo', overall: { average: 6.8, people: 6 }, criteria: [] },
  ],
}
