import type { FlowStepDefinition } from '../flows/model.js'

export const JOURNEY_MESSAGE = 'send_journey_message'
export const JOURNEY_CHECKIN = 'send_checkin'
export const JOURNEY_REVIEW = 'read_checkin'
export const JOURNEY_HANDOVER = 'hand_to_probation'
export const JOURNEY_EMAIL = 'draft_email'
export const JOURNEY_LEADER = 'nudge_leader'
export const PLACEHOLDER = /\[cole aqui[^\]]*\]/i

export const checkinQuestions = [
  { key: 'feeling', kind: 'scale', text: 'Como você está se sentindo neste começo?' },
  { key: 'clarity', kind: 'scale', text: 'Você sabe o que se espera de você agora?' },
  { key: 'welcome', kind: 'scale', text: 'Você se sente parte do time?' },
  { key: 'help', kind: 'open', text: 'O que ajudaria você agora?' },
] as const

const journeyStep = (
  input: Pick<FlowStepDefinition, 'key' | 'name' | 'day' | 'action'> & Partial<FlowStepDefinition>,
): FlowStepDefinition => ({
  detail: null,
  until: false,
  owner: 'agent',
  prepares: null,
  approval: 'people_team',
  collects: [],
  meetings: [],
  ...input,
})

export const journeyNames = {
  dayOne: 'Boas-vindas no dia da chegada',
  videos: 'Vídeos de onboarding',
  racialLiteracy: 'Letramento racial',
  weekCheckin: 'Check-in da primeira semana',
  monthCheckin: 'Check-in de 30 dias',
} as const

export const journeyDocuments = [
  {
    title: journeyNames.dayOne,
    body: 'Bom dia, {nome}! Hoje você chega na Árvore. A sua agenda de hoje já está no calendário: começa com o time de Gente, depois o DP e o café com {lideranca}. Qualquer dúvida, é só responder aqui.',
  },
  {
    title: journeyNames.videos,
    body: 'Oi, {nome}! Hoje é dia de conhecer a Árvore pelos vídeos de onboarding: [cole aqui o link dos vídeos]. Eles contam a nossa história, como trabalhamos e quem é quem.',
  },
  {
    title: journeyNames.racialLiteracy,
    body: 'Oi, {nome}! O programa de letramento racial faz parte da integração de todo mundo na Árvore. Ele começa com a atividade "Como você chega?", que já está liberada para você na plataforma da Árvore, e o convite do encontro está no seu calendário.',
  },
  {
    title: journeyNames.weekCheckin,
    body: 'Oi, {nome}! Como foi a primeira semana? São 4 perguntas rápidas. O time de Gente lê as respostas e, se algo precisar de atenção, combina um próximo passo com {lideranca}.',
  },
  {
    title: journeyNames.monthCheckin,
    body: 'Oi, {nome}! Já faz um mês que você chegou. Como está sendo? São as mesmas 4 perguntas rápidas da primeira semana.',
  },
]

export const journeySteps: FlowStepDefinition[] = [
  journeyStep({
    key: 'journey_day_one',
    name: journeyNames.dayOne,
    day: 0,
    action: JOURNEY_MESSAGE,
    prepares: 'A mensagem do dia no Slack, com a agenda',
  }),
  journeyStep({
    key: 'journey_videos',
    name: journeyNames.videos,
    day: 1,
    action: JOURNEY_MESSAGE,
    prepares: 'A mensagem com os vídeos de onboarding',
  }),
  journeyStep({
    key: 'journey_racial_literacy',
    name: journeyNames.racialLiteracy,
    day: 3,
    action: JOURNEY_MESSAGE,
    prepares: 'O lembrete da atividade de letramento racial',
  }),
  journeyStep({
    key: 'journey_week_checkin',
    name: journeyNames.weekCheckin,
    day: 4,
    action: JOURNEY_CHECKIN,
    prepares: 'O convite para as 4 perguntas e um lembrete se a pessoa não responder',
  }),
  journeyStep({
    key: 'journey_week_reading',
    name: 'Leitura do check-in da primeira semana',
    day: 4,
    action: JOURNEY_REVIEW,
    prepares: 'Lê as respostas e prepara o aviso à liderança quando há sinal de alerta',
  }),
  journeyStep({
    key: 'journey_month_checkin',
    name: journeyNames.monthCheckin,
    day: 29,
    action: JOURNEY_CHECKIN,
    prepares: 'O convite para as 4 perguntas e um lembrete se a pessoa não responder',
  }),
  journeyStep({
    key: 'journey_month_reading',
    name: 'Leitura do check-in de 30 dias',
    day: 29,
    action: JOURNEY_REVIEW,
    prepares: 'Lê as respostas e prepara o aviso à liderança quando há sinal de alerta',
  }),
  journeyStep({
    key: 'journey_handover',
    name: 'Passagem para a Experiência',
    day: 35,
    action: JOURNEY_HANDOVER,
    approval: null,
    prepares: 'Resume a integração para a Experiência, que segue com a liderança',
  }),
]
