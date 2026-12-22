import { exampleOrg, examplePeopleIds } from '../../../../src/org/fixtures.js'
import { ApiError } from '../../api/fetch-json.js'
import type {
  PersonBrief,
  Recipients,
  ReportChannel,
  ReportDetail,
  ReportOpening,
  ReportStatus,
  ReportSummary,
} from './api.js'

const brief = (key: string): PersonBrief => {
  const id = examplePeopleIds[key] ?? key
  const person = exampleOrg.people.find((candidate) => candidate.id === id)
  return { id, name: person?.name ?? key }
}

type ExampleMessage = {
  author: 'reporter' | 'recipient'
  person: PersonBrief | null
  text: string
  at: string
}

type ExampleReport = {
  id: string
  protocol: string
  channel: ReportChannel
  reporter: PersonBrief | null
  status: ReportStatus
  receivedOn: string
  closedAt: string | null
  content: string
  messages: ExampleMessage[]
  refused?: { person: PersonBrief; at: string }[]
}

const marta = brief('marta')
const cecilia = brief('cecilia')

export const exampleRecipients = [marta, cecilia]

const reply = (person: PersonBrief, text: string, at: string): ExampleMessage => ({
  author: 'recipient',
  person,
  text,
  at,
})

const reporter = (text: string, at: string): ExampleMessage => ({
  author: 'reporter',
  person: null,
  text,
  at,
})

export const exampleReportRows: ExampleReport[] = [
  {
    id: '6f1d2c3b-4a5e-4f60-8a71-9b0c1d2e3f01',
    protocol: 'KP7M-Q2XH',
    channel: 'slack',
    reporter: null,
    status: 'received',
    receivedOn: '2026-12-16',
    closedAt: null,
    content:
      'Nas reuniões de planejamento, uma pessoa do time faz piadas sobre a idade de quem acabou de chegar. Já pedimos para parar e continuou.',
    messages: [],
  },
  {
    id: '6f1d2c3b-4a5e-4f60-8a71-9b0c1d2e3f02',
    protocol: 'B4TR-9WNE',
    channel: 'web',
    reporter: null,
    status: 'in_review',
    receivedOn: '2026-12-10',
    closedAt: null,
    content:
      'Recebi um pedido para registrar horas que não trabalhei no fechamento do mês. Não sei se isso é normal e fiquei com receio de perguntar.',
    messages: [
      reply(
        marta,
        'Obrigada por escrever. Isso não é normal. Você lembra em que semana o pedido chegou e por qual canal?',
        '2026-12-11T14:20:00.000Z',
      ),
      reporter('Foi na última semana de novembro, por mensagem direta.', '2026-12-14T22:05:00.000Z'),
    ],
    refused: [{ person: brief('jorge'), at: '2026-12-12T18:44:00.000Z' }],
  },
  {
    id: '6f1d2c3b-4a5e-4f60-8a71-9b0c1d2e3f03',
    protocol: 'H8ZC-3FLD',
    channel: 'slack',
    reporter: brief('nina'),
    status: 'in_review',
    receivedOn: '2026-12-08',
    closedAt: null,
    content:
      'Quero contar que a escala de plantão do fim de ano foi feita sem consultar o time e caiu duas vezes nas mesmas pessoas.',
    messages: [
      reply(
        cecilia,
        'Recebemos e estamos olhando a escala com quem a montou. Volto aqui até sexta.',
        '2026-12-09T13:40:00.000Z',
      ),
    ],
  },
  {
    id: '6f1d2c3b-4a5e-4f60-8a71-9b0c1d2e3f04',
    protocol: 'W3PE-8HUS',
    channel: 'web',
    reporter: null,
    status: 'received',
    receivedOn: '2026-12-13',
    closedAt: null,
    content:
      'Nas entrevistas de que participo, uma pergunta sobre filhos aparece sempre para as candidatas e nunca para os candidatos.',
    messages: [
      reporter(
        'Esqueci de dizer: isso aconteceu em pelo menos três entrevistas neste mês.',
        '2026-12-13T19:12:00.000Z',
      ),
    ],
  },
  {
    id: '6f1d2c3b-4a5e-4f60-8a71-9b0c1d2e3f05',
    protocol: 'M2QY-6RJA',
    channel: 'web',
    reporter: null,
    status: 'closed',
    receivedOn: '2026-11-27',
    closedAt: '2026-12-05T17:30:00.000Z',
    content:
      'A sala de descanso fica trancada depois das 18h e quem faz o turno da noite não tem onde comer.',
    messages: [
      reply(
        marta,
        'Falamos com a operação do prédio. A sala passa a ficar aberta até as 23h.',
        '2026-12-02T12:00:00.000Z',
      ),
      reporter('Vi que abriu. Obrigado.', '2026-12-04T23:40:00.000Z'),
      reply(
        marta,
        'Que bom. Encerro o relato; se voltar a acontecer, escreva aqui.',
        '2026-12-05T17:30:00.000Z',
      ),
    ],
  },
  {
    id: '6f1d2c3b-4a5e-4f60-8a71-9b0c1d2e3f06',
    protocol: 'T9GN-4KVB',
    channel: 'slack',
    reporter: brief('hugo'),
    status: 'closed',
    receivedOn: '2026-11-03',
    closedAt: '2026-11-19T15:10:00.000Z',
    content: 'O reembolso de viagem está atrasado há dois meses e ninguém responde no canal de financeiro.',
    messages: [
      reply(
        cecilia,
        'O financeiro confirmou o pagamento para o dia 18. Pode nos avisar se não cair?',
        '2026-11-12T16:00:00.000Z',
      ),
      reporter('Caiu hoje.', '2026-11-18T20:00:00.000Z'),
    ],
  },
]

const summaryOf = (report: ExampleReport): ReportSummary => {
  const last = report.messages.at(-1)
  return {
    id: report.id,
    protocol: report.protocol,
    channel: report.channel,
    identified: report.reporter !== null,
    status: report.status,
    receivedOn: report.receivedOn,
    closedAt: report.closedAt,
    messages: report.messages.length,
    lastMessageAt: last?.at ?? null,
    lastMessageFrom: last?.author ?? null,
  }
}

export const exampleReports = (): ReportSummary[] => exampleReportRows.map(summaryOf)

const openingsOf = (report: ExampleReport): ReportOpening[] => {
  const first = `${report.receivedOn}T13:00:00.000Z`
  const readers = report.messages
    .filter((message) => message.author === 'recipient' && message.person)
    .map((message) => ({
      person: message.person,
      about: null,
      purpose: 'listening_reply',
      allowed: true,
      at: message.at,
    }))
  const refused = (report.refused ?? []).map((attempt) => ({
    person: attempt.person,
    about: null,
    purpose: 'listening_report',
    allowed: false,
    at: attempt.at,
  }))
  return [
    { person: marta, about: null, purpose: 'listening_report', allowed: true, at: first },
    {
      person: cecilia,
      about: null,
      purpose: 'listening_report',
      allowed: true,
      at: first.replace('T13', 'T16'),
    },
    ...readers,
    ...refused,
  ].sort((a, b) => b.at.localeCompare(a.at))
}

export function exampleReport(id: string): ReportDetail {
  const report = exampleReportRows.find((row) => row.id === id)
  if (!report) throw new ApiError(404, `/api/listening/reports/${id}`)
  return {
    id: report.id,
    protocol: report.protocol,
    channel: report.channel,
    identified: report.reporter !== null,
    status: report.status,
    receivedOn: report.receivedOn,
    closedAt: report.closedAt,
    reporter: report.reporter,
    content: report.content,
    messages: report.messages.map((message, index) => ({
      id: `${report.id.slice(0, 24)}${String(index + 1).padStart(12, '0')}`,
      ...message,
    })),
    involved: [],
    openings: openingsOf(report),
  }
}

export const examplePeopleChoices = (): PersonBrief[] =>
  exampleOrg.people
    .map((person) => ({ id: person.id, name: person.name }))
    .sort((a, b) => a.name.localeCompare(b.name))

export const exampleRecipientList = (): Recipients => ({
  recipients: exampleRecipients,
  changes: [
    {
      person: cecilia,
      change: 'added',
      changedBy: marta,
      approvedBy: [marta],
      changedAt: '2026-12-03T14:10:00.000Z',
    },
    {
      person: brief('gloria'),
      change: 'removed',
      changedBy: marta,
      approvedBy: [],
      changedAt: '2026-12-02T18:30:00.000Z',
    },
    {
      person: brief('gloria'),
      change: 'added',
      changedBy: marta,
      approvedBy: [marta],
      changedAt: '2026-11-20T12:00:00.000Z',
    },
    {
      person: marta,
      change: 'added',
      changedBy: brief('teresa'),
      approvedBy: [],
      changedAt: '2026-11-20T11:55:00.000Z',
    },
  ],
  requests: [
    {
      id: 'recipient-request-1',
      kind: 'recipient',
      person: brief('teresa'),
      requestedBy: brief('gloria'),
      createdAt: '2026-12-14T13:00:00.000Z',
      approvals: [],
      adminsFrom: '2026-12-21T13:00:00.000Z',
      canApprove: true,
      canRefuse: true,
      canCancel: true,
    },
    {
      id: 'holder-request-1',
      kind: 'recovery_holder',
      person: brief('teresa'),
      requestedBy: brief('gloria'),
      createdAt: '2026-12-14T13:05:00.000Z',
      approvals: [],
      adminsFrom: '2026-12-21T13:05:00.000Z',
      canApprove: true,
      canRefuse: true,
      canCancel: true,
    },
  ],
  canManage: true,
  addsDirectly: false,
})
