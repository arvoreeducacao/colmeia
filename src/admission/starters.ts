import type { CollectedDocument, FlowDefinition, FlowStepDefinition } from '../flows/model.js'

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

const definition = (collects: CollectedDocument[]): FlowDefinition => ({
  startsWith: 'application_hired',
  anchor: 'start_date',
  planApprover: null,
  board: null,
  documents: [],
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
    step({
      key: 'contract',
      name: 'Contrato assinado no Signatree',
      detail: 'Gente manda o contrato e marca quando a pessoa assinar',
      day: -10,
      owner: 'people_team',
    }),
    step({
      key: 'first_week',
      name: 'Primeira semana na agenda',
      day: -7,
      action: 'schedule_meetings',
      prepares: 'As reuniões na agenda de Gente e da liderança, sem conflito',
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
        { key: 'leader', title: 'Café com a liderança', day: 0, time: '11:00', minutes: 30, with: 'leader' },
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
    step({
      key: 'documents',
      name: 'Documentos',
      day: -10,
      action: 'request_documents',
      prepares: 'Pede cada documento à pessoa, confere e guarda',
      approval: 'people_team',
      collects,
    }),
    step({
      key: 'welcome',
      name: 'Mensagem de boas-vindas',
      day: -2,
      action: 'send_welcome',
      prepares: 'Data, como chegar e a agenda da primeira semana',
    }),
    step({
      key: 'access',
      name: 'Acessos do pacote do cargo',
      day: -1,
      action: 'prepare_access',
      prepares: 'Acompanha os pedidos em Acessos até ficarem prontos',
    }),
    step({
      key: 'first_day',
      name: 'Primeiro dia',
      day: 0,
      until: false,
      action: 'complete_admission',
      prepares: 'Marca a pessoa como em integração',
    }),
  ],
})

export const admissionStarters: { name: string; definition: FlowDefinition }[] = [
  {
    name: 'CLT',
    definition: definition([
      document('id_document', 'RG ou CNH', true),
      document('cpf', 'CPF', false),
      document('address_proof', 'Comprovante de endereço dos últimos 3 meses', true),
      document('work_card', 'Carteira de trabalho digital', true),
      document('pis', 'Número do PIS', false),
      document('bank_account', 'Comprovante da conta bancária', true),
      document('medical_exam', 'Exame admissional (ASO)', true, 'health'),
    ]),
  },
  {
    name: 'PJ e estágio',
    definition: definition([
      document('id_document', 'RG ou CNH', true),
      document('cpf', 'CPF', false),
      document('address_proof', 'Comprovante de endereço dos últimos 3 meses', true),
      document('company_document', 'Cartão CNPJ ou comprovante de matrícula', true),
      document('bank_account', 'Comprovante da conta bancária', true),
    ]),
  },
]
