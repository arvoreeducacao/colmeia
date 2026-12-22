import type { FlowStepDefinition } from '../flows/model.js'
import { JOURNEY_EMAIL, JOURNEY_LEADER, JOURNEY_MESSAGE } from './journey-starter.js'

export const RACIAL_LITERACY_FORM =
  'https://docs.google.com/forms/d/e/1FAIpQLSeHpZ_ehe4kGC1PAbE3T3V9RjLnFmQErUbLlmWCj7xsblq6VA/viewform'
export const ASSETS_URL = 'https://assets.arvore.dev'
export const ARRIVING_ACTIVITY = 54629
export const LEAVING_ACTIVITY = 54631

type Contract = 'clt' | 'pj'

const outward = (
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

const task = (
  input: Pick<FlowStepDefinition, 'key' | 'name' | 'day'> & Partial<FlowStepDefinition>,
): FlowStepDefinition => ({
  detail: null,
  until: true,
  owner: 'people_team',
  action: null,
  prepares: null,
  approval: null,
  collects: [],
  meetings: [],
  ...input,
})

export const emailNames = {
  proposal: 'E-mail da proposta',
  medicalExam: 'E-mail do exame admissional',
  bankAccount: 'E-mail da conta no Itaú',
  equipment: 'E-mail do envio do computador',
  firstDay: 'Como será o primeiro dia',
  workEmail: 'E-mail do acesso à conta da Árvore',
  essentials: 'Essenciais da chegada',
  howWeWork: 'Como a Árvore funciona',
  areas: 'Conhecendo as áreas',
  wellbeing: 'Qualidade de vida',
  roots: 'Raízes e combinados',
  evaluation: 'Avaliação da integração',
  social: 'Canais sociais',
  literacyClosing: 'Fechamento do letramento racial',
  leaderExpectations: 'Expectativas das primeiras semanas',
  leaderOneOnOnes: '1:1 semanal nos 3 primeiros meses',
} as const

const subjects: Record<string, string> = {
  [emailNames.proposal]: 'A sua proposta',
  [emailNames.medicalExam]: 'O seu exame admissional',
  [emailNames.bankAccount]: 'A sua conta no Itaú',
  [emailNames.equipment]: 'O envio do seu computador',
  [emailNames.firstDay]: 'Como será o seu primeiro dia',
  [emailNames.workEmail]: 'A sua conta de e-mail',
}

export const emailSubject = (stepName: string) => subjects[stepName] ?? stepName

const proposal: Record<Contract, string> = {
  clt: [
    'Oi, {nome}! Que bom que você topou vir para a {empresa}. Seguem os detalhes da proposta que combinamos na conversa:',
    'Contratação: CLT\nSalário: {remuneracao}\nInício: {data_inicio}',
    'Os benefícios de quem é CLT estão aqui: [cole aqui o link dos benefícios CLT].',
    'Para a gente preparar a sua chegada, preencha o formulário de boas-vindas em até 3 dias: [cole aqui o link do formulário de boas-vindas].',
    'Qualquer dúvida, é só responder este e-mail.',
  ].join('\n\n'),
  pj: [
    'Oi, {nome}! Que bom que você topou vir para a {empresa}. Seguem os detalhes da proposta que combinamos na conversa:',
    'Contratação: PJ\nValor mensal: {remuneracao}\nInício: {data_inicio}',
    'A ajuda de custo de quem é PJ está explicada aqui: [cole aqui o link da ajuda de custo PJ].',
    'Para a gente preparar a sua chegada, preencha o formulário de boas-vindas em até 3 dias: [cole aqui o link do formulário de boas-vindas].',
    'Qualquer dúvida, é só responder este e-mail.',
  ].join('\n\n'),
}

const firstDay: Record<Contract, string> = {
  clt: [
    'Oi, {nome}! Falta pouco para você chegar. O seu primeiro dia é {dia_inicio}, e a agenda está assim:',
    '{agenda_primeiro_dia}',
    'O convite de cada conversa chega na sua agenda do Google.',
    'Responda este e-mail com uma foto sua, de rosto e com fundo claro. Ela vai para a sua assinatura de e-mail e para o Slack.',
    'Se quiser incluir dependentes no plano de saúde, conte também quantos são. O DP pede os dados depois.',
    'Qualquer dúvida, é só responder este e-mail. Até lá!',
  ].join('\n\n'),
  pj: [
    'Oi, {nome}! Falta pouco para você chegar. O seu primeiro dia é {dia_inicio}, e a agenda está assim:',
    '{agenda_primeiro_dia}',
    'O convite de cada conversa chega na sua agenda do Google.',
    'Responda este e-mail com uma foto sua, de rosto e com fundo claro. Ela vai para a sua assinatura de e-mail e para o Slack.',
    'Qualquer dúvida, é só responder este e-mail. Até lá!',
  ].join('\n\n'),
}

const wellbeing: Record<Contract, string> = {
  clt: 'Oi, {nome}! Hoje é dia de conhecer o que a Árvore oferece para a sua qualidade de vida, do jeito que vale para quem é CLT: [cole aqui o link de qualidade de vida CLT].',
  pj: 'Oi, {nome}! Hoje é dia de conhecer o que a Árvore oferece para a sua qualidade de vida, do jeito que vale para quem é PJ: [cole aqui o link de qualidade de vida PJ].',
}

const payrollDocuments = [
  {
    title: `${emailNames.medicalExam} (Leitura)`,
    body: [
      'Oi, {nome}! O próximo passo da sua admissão é o exame admissional. Você pode ir sem agendar:',
      '[cole aqui a clínica, o endereço e o horário de atendimento]',
      'Leve um documento com foto. A clínica manda o resultado para dp@arvore.com.br e rh@superautor.com.br, e você não precisa mandar nada.',
      'Qualquer dúvida, é só responder este e-mail.',
    ].join('\n\n'),
  },
  {
    title: `${emailNames.medicalExam} (Escrita)`,
    body: [
      'Oi, {nome}! O próximo passo da sua admissão é o exame admissional. Você pode ir sem agendar:',
      'NITMED\nAv. Feliciano Sodré, 47, Centro, Niterói\nAtendimento das 7h às 11h',
      'Leve um documento com foto. A clínica manda o resultado direto para o nosso DP, e você não precisa mandar nada.',
      'Qualquer dúvida, é só responder este e-mail.',
    ].join('\n\n'),
  },
  {
    title: emailNames.bankAccount,
    body: [
      'Oi, {nome}! O seu salário é pago numa conta do Itaú no seu nome.',
      'Se o banco pedir os dados da empresa na abertura, a {empresa} tem o CNPJ {cnpj}.',
      'Com a conta aberta, mande o comprovante com banco, agência e conta pelo link de documentos da admissão, o mesmo em que você mandou os outros documentos.',
      'Qualquer dúvida, é só responder este e-mail.',
    ].join('\n\n'),
  },
]

export function emailDocuments(contract: Contract) {
  return [
    { title: emailNames.proposal, body: proposal[contract] },
    ...(contract === 'clt' ? payrollDocuments : []),
    {
      title: emailNames.equipment,
      body: [
        'Oi, {nome}! O seu computador já está a caminho do endereço que você informou no cadastro.',
        'Código de rastreio: [cole aqui o código de rastreio]\nPrevisão de chegada: [cole aqui a data prevista]',
        'A senha do computador chega em separado, pelo time de TI.',
      ].join('\n\n'),
    },
    { title: emailNames.firstDay, body: firstDay[contract] },
    {
      title: emailNames.workEmail,
      body: [
        'Oi, {nome}! A sua conta da {empresa} é {email_trabalho}. Para o primeiro acesso, entre no Google com esse e-mail, clique em "Esqueceu a senha?" e use o código que chega neste seu e-mail pessoal para criar a sua senha.',
        'No primeiro acesso, ative a verificação em duas etapas do Google em até 3 dias: [cole aqui o link do guia da verificação em duas etapas].',
        'Depois de entrar no Google, crie a sua conta no Slack com o mesmo e-mail por este link: {slack_cadastro}',
        'No seu primeiro dia, {data_inicio}, a gente começa às 9h com a conversa do time de Gente. O convite já está na sua agenda.',
      ].join('\n\n'),
    },
    {
      title: emailNames.essentials,
      body: [
        'Bom dia, {nome}! Alguns combinados para começar:',
        '- Vale-refeição: a recarga do Caju cai todo dia 25. Neste primeiro mês, o valor é proporcional aos dias trabalhados.',
        '- Pagamento: {dia_pagamento}.',
        '- Verificação em duas etapas do Google: se ainda não ativou, ative até o fim do terceiro dia.',
        '- Acesso às plataformas: [cole aqui o link do guia de acessos].',
        `- Foto e assinatura de e-mail: o guia está em ${ASSETS_URL}.`,
      ].join('\n'),
    },
    {
      title: emailNames.howWeWork,
      body: 'Oi, {nome}! Para entender como a Árvore funciona, com os times, os rituais e as ferramentas do dia a dia, comece por aqui: [cole aqui o link de como a Árvore funciona].',
    },
    {
      title: emailNames.areas,
      body: 'Oi, {nome}! Hoje é dia de conhecer as áreas da Árvore. Cada time gravou um vídeo curto contando o que faz: [cole aqui o link da pasta de vídeos das áreas].',
    },
    { title: emailNames.wellbeing, body: wellbeing[contract] },
    {
      title: emailNames.roots,
      body: [
        'Oi, {nome}! Hoje é dia de conhecer as Raízes, os valores da Árvore, e os nossos combinados de convivência:',
        '- Raízes: [cole aqui o link das Raízes]',
        '- Treinamento antiassédio: [cole aqui o link do treinamento antiassédio]',
        '- Guia de linguagem inclusiva: [cole aqui o link do guia de linguagem inclusiva]',
        '- Programa de letramento racial: [cole aqui o link do programa de letramento racial]',
        '- Canal de Escuta, para falar com segurança e, se quiser, sem se identificar: [cole aqui o link do Canal de Escuta]',
      ].join('\n'),
    },
    {
      title: emailNames.evaluation,
      body: 'Oi, {nome}! Fechando a primeira semana, conte como foi a sua integração: o geral, o time de Gente, o DP, a sua liderança, os vídeos e os treinamentos antiassédio e de letramento racial. Leva uns 5 minutos: [cole aqui o link do formulário de avaliação da integração].',
    },
    {
      title: emailNames.social,
      body: 'Oi, {nome}! A Árvore também tem canais para conversar sobre o que não é trabalho. Entre nos que tiverem a ver com você: [cole aqui a lista de canais sociais].',
    },
    {
      title: emailNames.literacyClosing,
      body: `Oi, {nome}! Faz um mês que você chegou. Para fechar o programa de letramento racial, faça a atividade "Como você sai?", que já está liberada para você na plataforma da Árvore, e depois preencha este formulário: ${RACIAL_LITERACY_FORM}`,
    },
    {
      title: emailNames.leaderExpectations,
      body: 'Oi, {lideranca}! {nome} está na primeira semana. É a hora de combinar o que se espera nas primeiras semanas: compartilhe o documento de expectativas e conversem sobre ele. O modelo está aqui: [cole aqui o link do modelo de expectativas].',
    },
    {
      title: emailNames.leaderOneOnOnes,
      body: 'Oi, {lideranca}! Nos 3 primeiros meses de {nome}, o combinado é ter um 1:1 por semana. Se ainda não está na agenda, vale marcar um horário fixo agora.',
    },
  ]
}

export function admissionEmailSteps(contract: Contract): FlowStepDefinition[] {
  return [
    outward({
      key: 'proposal_email',
      name: emailNames.proposal,
      detail: 'Contratação, valor, início, benefícios e o formulário de boas-vindas',
      day: -30,
      until: true,
      action: JOURNEY_EMAIL,
      prepares: 'O e-mail da proposta, para o DP aprovar; o valor sai do cadastro só na hora do envio',
      approval: 'payroll',
    }),
    ...(contract === 'clt'
      ? [
          outward({
            key: 'medical_exam_email',
            name: emailNames.medicalExam,
            day: -7,
            until: true,
            action: JOURNEY_EMAIL,
            prepares: 'O e-mail com a clínica da empresa da pessoa, para o DP aprovar',
            approval: 'payroll',
          }),
          outward({
            key: 'bank_account_email',
            name: emailNames.bankAccount,
            day: -7,
            until: true,
            action: JOURNEY_EMAIL,
            prepares: 'O e-mail com o CNPJ da empresa e o link de documentos para o comprovante',
            approval: 'payroll',
          }),
        ]
      : []),
    outward({
      key: 'equipment_email',
      name: emailNames.equipment,
      detail: 'Quem envia completa o rastreio e a data; nenhuma senha vai no texto',
      day: -5,
      until: true,
      action: JOURNEY_EMAIL,
      prepares: 'O e-mail do envio, para completar com o rastreio e a data',
    }),
    outward({
      key: 'first_day_email',
      name: emailNames.firstDay,
      detail: 'Com a agenda do primeiro dia, tirada dos convites já criados',
      day: -2,
      until: false,
      action: JOURNEY_EMAIL,
      prepares: 'O e-mail com a data, a agenda do primeiro dia e o pedido da foto',
    }),
    outward({
      key: 'work_email_email',
      name: emailNames.workEmail,
      detail: 'O primeiro acesso é pelo "Esqueceu a senha?" do Google, com o código no e-mail pessoal',
      day: -1,
      until: false,
      action: JOURNEY_EMAIL,
      prepares:
        'O e-mail com a conta, o link do Slack, a verificação em duas etapas e o horário do primeiro dia',
    }),
  ]
}

export function journeyExtraSteps(): FlowStepDefinition[] {
  return [
    task({
      key: 'arriving_activity',
      name: 'Liberar a atividade "Como você chega?"',
      detail: 'A atividade na Leitura, pelo acesso do comitê de letramento racial',
      day: 0,
      until: false,
    }),
    outward({
      key: 'journey_essentials',
      name: emailNames.essentials,
      day: 0,
      action: JOURNEY_MESSAGE,
      prepares: 'A mensagem com Caju, pagamento, verificação em duas etapas, acessos e foto',
    }),
    outward({
      key: 'journey_how_we_work',
      name: emailNames.howWeWork,
      day: 0,
      action: JOURNEY_MESSAGE,
      prepares: 'A mensagem com o material de como a Árvore funciona',
    }),
    outward({
      key: 'leader_expectations',
      name: emailNames.leaderExpectations,
      day: 1,
      action: JOURNEY_LEADER,
      prepares: 'O lembrete à liderança, no Slack',
    }),
    outward({
      key: 'journey_areas',
      name: emailNames.areas,
      day: 2,
      action: JOURNEY_MESSAGE,
      prepares: 'A mensagem com a pasta de vídeos das áreas',
    }),
    outward({
      key: 'leader_one_on_ones',
      name: emailNames.leaderOneOnOnes,
      day: 2,
      action: JOURNEY_LEADER,
      prepares: 'O lembrete à liderança, no Slack',
    }),
    outward({
      key: 'journey_wellbeing',
      name: emailNames.wellbeing,
      day: 3,
      action: JOURNEY_MESSAGE,
      prepares: 'A mensagem de qualidade de vida, do jeito que vale para a contratação da pessoa',
    }),
    outward({
      key: 'journey_roots',
      name: emailNames.roots,
      day: 4,
      action: JOURNEY_MESSAGE,
      prepares: 'A mensagem com Raízes, antiassédio, linguagem inclusiva, letramento e Canal de Escuta',
    }),
    outward({
      key: 'journey_evaluation',
      name: emailNames.evaluation,
      day: 4,
      action: JOURNEY_MESSAGE,
      prepares: 'O convite para o formulário de avaliação da integração',
    }),
    outward({
      key: 'journey_social',
      name: emailNames.social,
      day: 5,
      action: JOURNEY_MESSAGE,
      prepares: 'A mensagem com os canais sociais',
    }),
    task({
      key: 'leaving_activity',
      name: 'Liberar a atividade "Como você sai?"',
      detail: 'A atividade na Leitura, pelo acesso do comitê de letramento racial',
      day: 28,
      until: false,
    }),
    outward({
      key: 'journey_literacy_closing',
      name: emailNames.literacyClosing,
      day: 29,
      action: JOURNEY_MESSAGE,
      prepares: 'O lembrete da atividade "Como você sai?" e do formulário de conclusão',
    }),
  ]
}
