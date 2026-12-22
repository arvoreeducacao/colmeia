import type { FlowDefinition, FlowStepDefinition } from '../flows/model.js'
import { contractorEmailDocuments, exitEmailDocuments, exitEmailNames } from './email-starter.js'
import { RECORD_TALK, TALK_STEP_NAME } from './talk-model.js'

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

export const offboardingStarter: FlowDefinition = {
  startsWith: 'request',
  anchor: 'end_date',
  planApprover: 'people_team',
  board: null,
  documents: exitEmailDocuments.map((document) => ({ ...document })),
  steps: [
    step({
      key: 'exit',
      name: 'Tipo, motivo e último dia',
      detail: 'Aviso prévio pela CLT, contado do tempo de casa',
      day: -30,
      action: 'draft_exit',
      prepares: 'O tipo de saída, o motivo, o aviso e o último dia a partir do pedido',
      approval: 'people_team',
    }),
    step({
      key: 'conversation',
      name: 'Conversa de desligamento',
      detail: 'Liderança conversa com a pessoa antes de qualquer aviso',
      day: -30,
      owner: 'leader',
      action: 'prepare_conversation',
      prepares: 'O roteiro da conversa, com as datas e os próximos passos',
    }),
    step({
      key: 'exit_interview',
      name: 'Entrevista de saída',
      day: -5,
      action: 'schedule_exit_interview',
      prepares: 'A entrevista na agenda de Gente, depois da conversa',
      meetings: [
        {
          key: 'exit_interview',
          title: 'Entrevista de saída',
          day: -2,
          time: '15:00',
          minutes: 30,
          with: 'people_team',
        },
      ],
    }),
    step({
      key: 'exit_talk',
      name: TALK_STEP_NAME,
      detail: 'Só quando a pessoa pediu para sair',
      day: -1,
      owner: 'people_team',
      action: RECORD_TALK,
    }),
    step({
      key: 'payroll_conversation',
      name: 'Conversa de desligamento com o DP',
      detail: 'Documentos, rescisão e devolução do equipamento',
      day: -3,
      action: 'schedule_exit_interview',
      prepares: 'A conversa na agenda do DP e da pessoa, depois da conversa com a liderança',
      meetings: [
        {
          key: 'payroll_conversation',
          title: 'Conversa de desligamento com o DP',
          day: -3,
          time: '10:00',
          minutes: 30,
          with: 'payroll',
        },
      ],
    }),
    step({
      key: 'inform',
      name: 'Próximos passos para a pessoa',
      detail: null,
      day: -3,
      action: 'inform_person',
      prepares: 'A mensagem no Slack da pessoa com o último dia e as reuniões marcadas',
      approval: 'people_team',
    }),
    step({
      key: 'severance_email',
      name: exitEmailNames.severance,
      detail: 'Prazo da rescisão, exame e equipamentos',
      day: -3,
      action: 'draft_email',
      prepares: 'O e-mail com os próximos passos, para o endereço pessoal, depois da conversa',
      approval: 'people_team',
    }),
    step({
      key: 'revoke',
      name: 'Fim dos acessos',
      detail:
        'suspender e encaminhar o e-mail, transferir o Google Drive e desativar Slack, TeamGuide e Feedz',
      day: -3,
      action: 'request_revoke',
      prepares: 'A lista de acessos para Gente tirar no fim do último dia',
      approval: 'people_team',
    }),
    step({
      key: 'benefits',
      name: 'Pedido ao DP do fim dos benefícios',
      detail: 'cancelar Woba e Gympass e tirar a pessoa e os dependentes do app da Árvore',
      day: -3,
      action: 'request_benefits_end',
      prepares: 'O pedido ao DP no Slack, e o lembrete três dias depois da saída',
      approval: 'people_team',
    }),
    step({
      key: 'leitura_exit',
      name: 'Turma Ex Galhos e e-mail pessoal na Leitura',
      detail: 'Só para quem continua com acesso à Árvore depois da saída',
      day: -1,
      action: 'prepare_leitura_offboarding',
      prepares: 'O que muda na plataforma da Árvore, com o e-mail atual e o link da tela do backoffice',
      approval: 'people_team',
    }),
    step({
      key: 'documents',
      name: 'Documentos do desligamento',
      detail: 'Carta de aviso, exame demissional e termo de rescisão',
      day: -1,
      owner: 'people_team',
    }),
    step({
      key: 'equipment',
      name: 'Devolução de equipamentos',
      day: 0,
      owner: 'people_team',
    }),
    step({
      key: 'questions_email',
      name: exitEmailNames.questions,
      detail: 'Plano de saúde, FGTS e holerites',
      day: 0,
      until: false,
      action: 'draft_email',
      prepares: 'O e-mail com as dúvidas comuns, para o endereço pessoal, na manhã do último dia',
      approval: 'people_team',
    }),
    step({
      key: 'end',
      name: 'Último dia e acessos',
      detail: 'No fim do último dia, a pessoa sai da Colmeia e os acessos são revogados',
      day: 0,
      until: false,
      action: 'end_contract',
      prepares: 'Encerra o vínculo e acompanha a revogação de cada acesso',
    }),
    step({
      key: 'severance',
      name: 'Rescisão para o DP validar',
      detail: 'Pagamento em até 10 dias depois do último dia',
      day: 10,
      action: 'prepare_severance',
      prepares: 'O que entra na rescisão para este tipo de saída e o prazo de pagamento',
      approval: 'payroll',
    }),
  ],
}

const contractorSteps: Record<string, Partial<FlowStepDefinition>> = {
  exit: { detail: 'Aviso conforme o contrato de prestação de serviços' },
  payroll_conversation: { detail: 'Documentos, último pagamento e devolução do equipamento' },
  severance_email: {
    name: exitEmailNames.nextSteps,
    detail: 'Encerramento do contrato, última nota fiscal e equipamentos',
  },
  documents: {
    name: 'Documentos do encerramento',
    detail: 'Encerramento do contrato assinado e última nota fiscal',
  },
  questions_email: { detail: 'Último pagamento, benefícios e contato' },
}

export const contractorStarter: FlowDefinition = {
  ...offboardingStarter,
  contract: 'pj',
  documents: contractorEmailDocuments.map((document) => ({ ...document })),
  steps: offboardingStarter.steps
    .filter((item) => item.action !== 'prepare_severance')
    .map((item) => ({ ...item, ...contractorSteps[item.key] })),
}

export const offboardingStarters = [
  { name: 'Desligamento', definition: offboardingStarter },
  { name: 'Desligamento PJ', definition: contractorStarter },
]
