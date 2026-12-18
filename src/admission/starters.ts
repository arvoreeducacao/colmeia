import type { CollectedDocument, FlowDefinition, FlowStepDefinition } from '../flows/model.js'
import { admissionEmailSteps, emailDocuments, journeyExtraSteps } from './email-starter.js'
import { JOURNEY_HANDOVER, journeyDocuments, journeySteps } from './journey-starter.js'

const step = (input: Partial<FlowStepDefinition> & Pick<FlowStepDefinition, 'key' | 'name' | 'day'>) => ({
  detail: null,
  until: true,
  owner: 'agent' as const,
  action: null,
  prepares: null,
  approval: null,
  collects: [],
  meetings: [],
  ...input,
})

const document = (key: string, name: string, required: boolean, tier: 'personal' | 'health' = 'personal') =>
  ({ key, name, tier, required }) satisfies CollectedDocument

const handover = journeySteps.filter((item) => item.action === JOURNEY_HANDOVER)
const journey = [
  ...[...journeySteps.filter((item) => item.action !== JOURNEY_HANDOVER), ...journeyExtraSteps()].sort(
    (a, b) => a.day - b.day,
  ),
  ...handover,
]

const definition = (collects: CollectedDocument[], payroll: boolean): FlowDefinition => {
  const emails = admissionEmailSteps(payroll ? 'clt' : 'pj')
  const email = (key: string) => emails.filter((item) => item.key === key)
  return {
    startsWith: 'application_hired',
    anchor: 'start_date',
    planApprover: null,
    board: null,
    documents: [...journeyDocuments, ...emailDocuments(payroll ? 'clt' : 'pj')],
    steps: [
      step({
        key: 'record',
        name: 'Cadastro da pessoa',
        detail: 'Time, liderança, cargo, e-mail de trabalho e data de início',
        day: -30,
        action: 'draft_record',
        prepares: 'O cadastro a partir da vaga e da candidatura',
        approval: 'people_team',
      }),
      ...email('proposal_email'),
      step({
        key: 'contract',
        name: 'Contrato assinado no Signatree',
        detail: 'O agente prepara o contrato, Gente aprova o envio e o passo fecha quando a pessoa assina',
        day: -10,
        action: 'send_contract',
        prepares: 'O contrato no Signatree com o modelo do tipo de contratação',
        approval: 'people_team',
      }),
      step({
        key: 'accounts',
        name: 'Pedido das contas ao TI',
        detail: 'e-mail da Árvore, grupos de e-mail, Slack, app da Árvore e alias da Super',
        day: -10,
        action: 'request_accounts',
        prepares: 'O pedido ao TI com cada conta, e o lembrete dois dias antes do início',
        approval: 'people_team',
      }),
      step({
        key: 'equipment',
        name: 'Envio do equipamento',
        detail: 'o computador e o que mais o cargo usa',
        day: -7,
        action: 'request_equipment',
        prepares: 'O pedido de envio com a data, e o lembrete três dias antes do início',
        approval: 'people_team',
      }),
      ...email('equipment_email'),
      step({
        key: 'first_week',
        name: 'Primeira semana na agenda',
        day: -7,
        action: 'schedule_meetings',
        prepares: 'As reuniões na agenda de Gente e da liderança, sem conflito',
        approval: 'people_team',
        meetings: [
          {
            key: 'welcome',
            title: 'Boas-vindas com Gente',
            day: 0,
            time: '09:00',
            minutes: 60,
            with: 'people_team',
          },
          {
            key: 'benefits',
            title: 'DP e benefícios',
            day: 0,
            time: '10:00',
            minutes: 30,
            with: 'people_team',
          },
          {
            key: 'leader',
            title: 'Café com a liderança',
            day: 0,
            time: '11:00',
            minutes: 30,
            with: 'leader',
          },
          { key: 'ceo', title: 'Onboarding com o CEO', day: 1, time: '10:00', minutes: 60, with: 'ceo' },
          {
            key: 'videos',
            title: 'Vídeos de onboarding',
            day: 1,
            time: '14:00',
            minutes: 90,
            with: 'people_team',
          },
          {
            key: 'harassment',
            title: 'Treinamento antiassédio',
            day: 2,
            time: '10:00',
            minutes: 60,
            with: 'people_team',
          },
          {
            key: 'racial_literacy',
            title: 'Letramento racial',
            day: 3,
            time: '10:00',
            minutes: 90,
            with: 'people_team',
          },
          {
            key: 'week_one',
            title: 'Como foi a primeira semana',
            day: 4,
            time: '16:00',
            minutes: 30,
            with: 'leader',
          },
        ],
      }),
      ...(payroll
        ? [
            step({
              key: 'medical_exam',
              name: 'Exame admissional',
              detail: 'O DP marca com a clínica; dados a confirmar com DP',
              day: -5,
              action: 'follow_medical_exam',
              prepares: 'Acompanha o ASO no link de documentos até chegar, para o DP conferir',
              approval: 'payroll',
            }),
            ...email('medical_exam_email'),
          ]
        : []),
      step({
        key: 'documents',
        name: 'Documentos',
        day: -10,
        action: 'request_documents',
        prepares: 'Pede cada documento à pessoa, confere e guarda',
        approval: 'people_team',
        collects,
      }),
      ...email('bank_account_email'),
      ...(payroll
        ? [
            step({
              key: 'health_plan',
              name: 'Inclusão no plano de saúde',
              detail: 'Dados a confirmar com DP',
              day: -3,
              action: 'prepare_health_plan',
              prepares: 'A inclusão a partir do cadastro, para o DP mandar à operadora, e o lembrete',
              approval: 'payroll',
            }),
            step({
              key: 'accountant',
              name: 'Pacote de admissão para o contador',
              detail: 'Dados a confirmar com DP',
              day: -3,
              action: 'prepare_accountant_package',
              prepares: 'O cadastro e a lista de documentos, para o DP aprovar e mandar ao contador',
              approval: 'payroll',
            }),
          ]
        : []),
      step({
        key: 'signature',
        name: 'Assinatura de e-mail',
        detail: 'Foto e assinatura seguem o guia de assets.arvore.dev, que Gente divide com Comunicação',
        day: -5,
        action: 'draft_signature',
        prepares: 'A assinatura a partir do cadastro; a foto chega na resposta das boas-vindas',
        approval: 'people_team',
      }),
      step({
        key: 'leader_brief',
        name: 'Aviso da chegada à liderança',
        detail: 'mesa, acessos do time e a primeira tarefa da pessoa',
        day: -3,
        action: 'brief_leader',
        prepares: 'A data, o cargo e a primeira semana, no Slack da liderança',
        approval: 'people_team',
      }),
      step({
        key: 'welcome',
        name: 'Mensagem de boas-vindas',
        day: -2,
        action: 'send_welcome',
        prepares: 'Data, como chegar e a agenda da primeira semana',
        approval: 'people_team',
      }),
      step({
        key: 'access',
        name: 'Acessos do pacote do cargo',
        day: -1,
        action: 'prepare_access',
        prepares: 'Acompanha os pedidos em Acessos até ficarem prontos',
      }),
      ...email('work_email_email'),
      step({
        key: 'first_day',
        name: 'Primeiro dia',
        day: 0,
        until: false,
        action: 'complete_admission',
        prepares: 'Marca a pessoa como em integração',
      }),
      step({
        key: 'kit',
        name: 'Entrega do kit de onboarding',
        detail: 'o kit de onboarding',
        day: 4,
        action: 'request_kit',
        prepares: 'O pedido de entrega na primeira semana, e o lembrete no prazo',
        approval: 'people_team',
      }),
      ...journey,
    ],
  }
}

export const admissionStarters: { name: string; definition: FlowDefinition }[] = [
  {
    name: 'CLT',
    definition: definition(
      [
        document('id_document', 'RG ou CNH', true),
        document('cpf', 'CPF', false),
        document('address_proof', 'Comprovante de endereço dos últimos 3 meses', true),
        document('work_card', 'Carteira de trabalho digital', true),
        document('pis', 'Número do PIS', false),
        document('bank_account', 'Comprovante da conta bancária', true),
        document('medical_exam', 'Exame admissional (ASO)', true, 'health'),
      ],
      true,
    ),
  },
  {
    name: 'PJ e estágio',
    definition: definition(
      [
        document('id_document', 'RG ou CNH', true),
        document('cpf', 'CPF', false),
        document('address_proof', 'Comprovante de endereço dos últimos 3 meses', true),
        document('company_document', 'Cartão CNPJ ou comprovante de matrícula', true),
        document('bank_account', 'Comprovante da conta bancária', true),
      ],
      false,
    ),
  },
]
