import { type FlowTemplate, flowTemplateSchema } from './types.js'

export const recruitingTemplate: FlowTemplate = flowTemplateSchema.parse({
  key: 'recruiting',
  version: 1,
  name: 'Vaga',
  approvalPoints: [
    { key: 'open_opening', name: 'Abrir a vaga', approver: 'people_team' },
    { key: 'send_feedback', name: 'Mandar devolutivas', approver: 'people_team' },
    { key: 'offer', name: 'Proposta', approver: 'people_team' },
  ],
  stages: [
    {
      key: 'screening',
      name: 'Triagem',
      owner: 'agent',
      passRule: 'perfil e requisitos obrigatórios batem',
      minScore: null,
      schedulesInterview: false,
    },
    {
      key: 'assessment',
      name: 'Prova de IA',
      owner: 'agent',
      passRule: 'nota 7 ou mais',
      minScore: 7,
      schedulesInterview: false,
    },
    {
      key: 'conversation',
      name: 'WhatsApp',
      owner: 'agent',
      passRule: 'faixa e horário batem',
      minScore: null,
      schedulesInterview: false,
    },
    {
      key: 'people_interview',
      name: 'Dinâmica',
      owner: 'people_team',
      passRule: null,
      minScore: null,
      schedulesInterview: true,
    },
    {
      key: 'leader_interview',
      name: 'Conversa com líder',
      owner: 'leader',
      passRule: null,
      minScore: null,
      schedulesInterview: true,
    },
    {
      key: 'offer',
      name: 'Proposta',
      owner: 'people_team',
      passRule: null,
      minScore: null,
      schedulesInterview: false,
    },
  ],
})
