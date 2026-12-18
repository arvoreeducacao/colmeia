import type { FakeAnswer } from '../agents/fake-gateway.js'
import type { ModelCall } from '../agents/gateway.js'
import type { OpeningDraft, ScreeningResult } from './types.js'

export const exampleDraft: OpeningDraft = {
  title: 'SDR Júnior',
  teamName: 'Novos Negócios',
  headcount: 1,
  workplace: { mode: 'hybrid', city: 'Rio de Janeiro', onsiteDays: 3 },
  contract: 'clt',
  pay: { currency: 'BRL', min: 2000, max: 2600, commission: true },
  payRationale: 'Mesma faixa da última vaga de SDR, com comissão.',
  summary: 'Você abre conversas com escolas e marca a primeira reunião do time comercial.',
  responsibilities: ['Fazer de 40 a 60 ligações por dia', 'Registrar cada contato no CRM'],
  requirements: ['Escrever bem no WhatsApp', 'Gostar de meta semanal'],
  profile: {
    mustHave: ['Mora no Rio de Janeiro ou região', 'Escreve mensagens claras'],
    niceToHave: ['Já trabalhou com vendas'],
    dealBreakers: ['Não pode trabalhar presencialmente três dias por semana'],
  },
  sourcing: {
    channels: [
      { channel: 'Página de carreiras', why: 'Quem já conhece a empresa' },
      {
        channel: 'Comunidades de mulheres em vendas',
        why: 'Amplia o alcance para quem vendas costuma deixar de fora',
      },
    ],
    searchQueries: ['SDR júnior Rio de Janeiro'],
    inclusionNotes: ['Experiência fora do emprego formal conta'],
  },
  assessment: {
    case: 'Uma coordenadora de escola respondeu "agora não" no WhatsApp. Escreva a sua próxima mensagem.',
    maxChars: 600,
    timeLimitMinutes: 20,
    rubric: ['Entende o contexto da escola', 'Propõe um próximo passo concreto'],
  },
  level: 'Pleno',
  affirmative: false,
  affirmativeGroup: null,
  urgency: null,
  notes: null,
}

export function screeningAnswer(call: ModelCall<unknown>): ScreeningResult {
  const outOfProfile = call.prompt.includes('mora em Manaus')
  const weak = call.prompt.includes('resposta genérica')
  return {
    profile: {
      passed: !outOfProfile,
      reasons: [
        outOfProfile
          ? 'Mora fora do Rio e a vaga pede três dias no escritório.'
          : 'Mora no Rio e escreve bem.',
      ],
    },
    assessment: {
      score: weak ? 4.5 : 8.5,
      criteria: [
        {
          criterion: 'Propõe um próximo passo concreto',
          met: !weak,
          note: weak
            ? 'A mensagem não propõe um próximo passo.'
            : 'Propõe uma conversa curta na semana seguinte.',
        },
      ],
    },
    summary: 'Escreve bem e já atendeu clientes por WhatsApp.',
    suggestedQuestions: ['Como você lida com um "não"? Mostra resiliência.'],
    candidateFeedback: 'Agradecemos a candidatura. Desta vez seguimos com outras pessoas.',
  }
}

export function conversationAnswer(call: ModelCall<unknown>) {
  if (call.prompt.includes('candidate: Topo a faixa')) {
    return {
      reply: 'Ótimo! Vou marcar a próxima etapa.',
      decision: 'advance',
      reason: 'Faixa e horário batem.',
      teamQuestion: null,
    }
  }
  if (call.prompt.includes('candidate: Só posso remoto')) {
    return {
      reply: 'Entendi, agradecemos a sinceridade.',
      decision: 'reject',
      reason: 'Só pode trabalhar remoto.',
      teamQuestion: null,
    }
  }
  if (
    call.prompt.includes('candidate: Quantas viagens') &&
    !call.prompt.includes('Quantas viagens por mês a vaga tem?')
  ) {
    return {
      reply: 'Boa pergunta! Vou confirmar com o time de Gente e te retorno.',
      decision: 'continue',
      reason: 'Perguntou das viagens, que a vaga não diz.',
      teamQuestion: 'Quantas viagens por mês a vaga tem?',
    }
  }
  return {
    reply:
      'Oi! Vi sua inscrição. A faixa é de R$ 2.000 a 2.600 e são três dias no escritório. Funciona para você?',
    decision: 'continue',
    reason: 'Ainda não sei se a faixa serve.',
    teamQuestion: null,
  }
}

export function requestTextOf(prompt: string): string {
  return prompt.slice(prompt.lastIndexOf('"""', prompt.length - 4) + 3, -3)
}

export function exampleRequestTurn(call: ModelCall<unknown>) {
  const text = requestTextOf(call.prompt)
  return {
    kind: 'instruction',
    answer: 'Anotou para a triagem: vale a partir da próxima candidatura triada.',
    lessons: [{ step: 'screening', lesson: text }],
  }
}

export const recruitingAnswers: Record<string, FakeAnswer> = {
  'recruiting.opening_request': exampleRequestTurn,
  'recruiting.opening_intake': {
    title: 'SDR Júnior',
    teamName: 'Novos Negócios',
    previousOpeningId: null,
    hiringManagerId: null,
    questions: [
      {
        id: 'onsite',
        question: 'Quantos dias no escritório?',
        options: ['2', '3', '5'],
        field: 'Dias no escritório',
        suggestion: { option: 1, reason: 'as vagas de SDR do ano pedem 3 dias' },
      },
    ],
  },
  'recruiting.opening_draft': (call: ModelCall<unknown>) =>
    call.prompt.includes('asked: """Faixa acima')
      ? { ...exampleDraft, pay: { currency: 'BRL', min: 1800, max: 2400, commission: true } }
      : exampleDraft,
  'recruiting.screening': screeningAnswer,
  'recruiting.conversation': conversationAnswer,
  'recruiting.stranger_reply': {
    reply:
      'Oi! Este número é do time de Gente para processos seletivos e admissões. Se você está num processo, mande o seu nome completo e o e-mail que usou.',
  },
  'recruiting.assessment_check': {
    name: 'Retomar escola que disse agora não',
    referenceAnswer:
      'Entendo, fim de bimestre é corrido. Posso te mandar na terça um resumo de dois minutos?',
    weakAnswer: 'Olá! Segue nossa apresentação, uma resposta genérica sobre a empresa.',
  },
  'recruiting.rejection_feedback': {
    feedback: 'Agradecemos a conversa. Seguimos com outras pessoas nesta vaga.',
  },
}
