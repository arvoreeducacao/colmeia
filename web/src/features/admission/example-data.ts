import { checkinQuestions } from '../../../../src/admission/journey-starter.js'
import { admissionStarters } from '../../../../src/admission/starters.js'
import { addDays, type FlowStepDefinition, stepDates } from '../../../../src/flows/model.js'
import { exampleOrg, examplePeopleIds, exampleTeamIds } from '../../../../src/org/fixtures.js'
import type {
  AdmissionRequest,
  BookedMeeting,
  DocumentFile,
  DocumentRow,
  JourneyView,
  RecordView,
  RequestView,
  StepView,
} from './api.js'

export const exampleRequestIds = {
  arriving: '00000000-0000-4000-8000-dddd00000001',
  proposed: '00000000-0000-4000-8000-dddd00000002',
  arrived: '00000000-0000-4000-8000-dddd00000003',
  firstDays: '00000000-0000-4000-8000-dddd00000004',
}

const positionId = (title: string) =>
  exampleOrg.positions.find((position) => position.title === title)?.id ?? null

function today(): string {
  return new Date().toISOString().slice(0, 10)
}

function nextMonday(from: string): string {
  const day = new Date(`${from}T12:00:00Z`).getUTCDay()
  return addDays(from, ((8 - day) % 7) + 7)
}

const startDate = () => nextMonday(today())

const mondayOf = (date: string) => addDays(date, -((new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7))

export const startedOn = (requestId: string) =>
  requestId === exampleRequestIds.firstDays ? mondayOf(today()) : addDays(startDate(), -21)

const at = (date: string, time: string) => `${date}T${time}:00-03:00`

const isoAt = (date: string, time: string) => new Date(at(date, time)).toISOString()

function request(
  id: string,
  title: string,
  anchorDate: string | null,
  waitingOn: AdmissionRequest['waitingOn'] = [],
  waitingSteps: AdmissionRequest['waitingSteps'] = [],
): AdmissionRequest {
  return {
    id,
    kind: 'admission',
    title,
    personId: anchorDate ? '00000000-0000-4000-8000-eeee00000001' : null,
    status: 'running',
    anchorDate,
    error: null,
    createdAt: isoAt(addDays(today(), -12), '10:00'),
    closedAt: null,
    waitingOn,
    waitingSteps,
  }
}

export function admissionListExample(): { requests: AdmissionRequest[] } {
  return {
    requests: [
      request(
        exampleRequestIds.arriving,
        'Admissão · Aurora Lins',
        startDate(),
        ['payroll', 'people_team'],
        [
          { owner: 'people_team', name: 'Como será o primeiro dia', dueDate: addDays(startDate(), -3) },
          { owner: 'payroll', name: 'Exame admissional', dueDate: addDays(startDate(), -5) },
        ],
      ),
      request(exampleRequestIds.proposed, 'Admissão · Benício Prado', null),
    ],
  }
}

const definitionSteps = (admissionStarters[0]?.definition.steps ?? []) as FlowStepDefinition[]

type StepState = Pick<StepView, 'status' | 'note'> & { output?: unknown }

function steps(anchor: string | null, states: Record<string, StepState>): StepView[] {
  return definitionSteps.map((definition, position) => {
    const state = states[definition.key] ?? { status: 'pending', note: null }
    return {
      key: definition.key,
      position,
      definition,
      owner: definition.owner,
      approval: definition.approval,
      status: state.status,
      note: state.note,
      output: state.output ?? null,
      dueDate: stepDates(definition, anchor).dueDate,
      canAct: true,
      canDecide: definition.approval !== null,
    }
  })
}

const longDay = (date: string) =>
  new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${date}T12:00:00Z`))

const firstDayLines = '9h: Boas-vindas com Gente\n10h: DP e benefícios\n11h30: Café com a liderança'

function meetings(anchor: string): BookedMeeting[] {
  const people = examplePeopleIds
  return [
    {
      key: 'welcome',
      title: 'Boas-vindas com Gente',
      day: 0,
      time: '09:00',
      end: '10:00',
      host: people.marta,
    },
    { key: 'benefits', title: 'DP e benefícios', day: 0, time: '10:00', end: '10:30', host: people.joana },
    {
      key: 'leader',
      title: 'Café com a liderança',
      day: 0,
      time: '11:30',
      end: '12:00',
      host: people.icaro,
      moved: '11:00',
    },
    {
      key: 'week_one',
      title: 'Como foi a primeira semana',
      day: 4,
      time: '16:00',
      end: '16:30',
      host: people.icaro,
    },
  ].map((meeting) => {
    const date = addDays(anchor, meeting.day)
    return {
      key: meeting.key,
      title: meeting.title,
      startsAt: isoAt(date, meeting.time),
      endsAt: isoAt(date, meeting.end),
      hostId: meeting.host as string,
      movedFrom: meeting.moved ? isoAt(date, meeting.moved) : null,
    }
  })
}

const arrivedNames: Record<string, string> = {
  [exampleRequestIds.firstDays]: 'Caio Prado',
  [exampleRequestIds.arrived]: 'Téo Lins',
}

const firstWord = (name: string) => name.split(' ')[0] ?? name

function renamed<T>(value: T, from: string, to: string): T {
  return JSON.parse(JSON.stringify(value).replaceAll(from, to)) as T
}

export function admissionViewExample(requestId: string): RequestView {
  const name = arrivedNames[requestId]
  if (name) {
    const view = arrivedExample(requestId)
    return renamed(renamed(view, 'Aurora Lins', name), 'Aurora', firstWord(name))
  }
  return beforeExample(requestId)
}

function arrivedExample(requestId: string): RequestView {
  const template = { id: '00000000-0000-4000-8000-ffff00000001', name: 'CLT', version: 3 }
  const arrival = startedOn(requestId)
  return {
    request: request(requestId, 'Admissão · Aurora Lins', arrival),
    template,
    steps: steps(arrival, {
      record: { status: 'done', note: 'Cadastro criado.' },
      contract: { status: 'done', note: 'Assinado no Signatree.' },
      first_week: { status: 'done', note: '4 reuniões marcadas.', output: { meetings: meetings(arrival) } },
      accounts: { status: 'done', note: 'Contas criadas.' },
      equipment: { status: 'done', note: 'Notebook entregue.' },
      documents: { status: 'done', note: '7 de 7 documentos.' },
      signature: { status: 'done', note: 'Contrato assinado.' },
      leader_brief: { status: 'done', note: 'Ícaro recebeu o resumo da chegada.' },
      ...Object.fromEntries(
        [
          'proposal_email',
          'medical_exam_email',
          'bank_account_email',
          'equipment_email',
          'first_day_email',
          'work_email_email',
        ].map((key, index) => [
          key,
          {
            status: 'done' as const,
            note: 'Aprovado e mandado por e-mail.',
            output: {
              draft: 'Oi, Aurora! Está tudo certo para a sua chegada.',
              sentAt: isoAt(addDays(arrival, index * 2 - 14), '09:00'),
            },
          },
        ]),
      ),
      access: { status: 'done', note: '3 acessos liberados.' },
      first_day: { status: 'done', note: 'Aurora começou. A IA abriu o período de experiência.' },
      kit: { status: 'done', note: 'Kit entregue.' },
      journey_day_one: { status: 'done', note: 'Mensagem enviada no Slack.' },
      journey_videos: {
        status: 'awaiting_approval',
        note: 'O texto do modelo tem um trecho para completar. Complete aqui na mensagem ou no modelo.',
        output: {
          draft:
            'Oi, Aurora! Hoje é dia de conhecer a Árvore pelos vídeos de onboarding: [cole aqui o link dos vídeos]. Eles contam a nossa história, como trabalhamos e quem é quem.',
          sentAt: null,
          needsText: true,
        },
      },
      journey_racial_literacy: { status: 'done', note: 'Mensagem enviada no Slack.' },
      journey_week_checkin: {
        status: 'awaiting_approval',
        note: 'Convite pronto. Aprove para a IA mandar no Slack.',
        output: {
          draft:
            'Oi, Aurora! Como foi a primeira semana? São 4 perguntas rápidas. O time de Gente lê as respostas e, se algo precisar de atenção, combina um próximo passo com Ícaro.',
        },
      },
    }),
  }
}

function beforeExample(requestId: string): RequestView {
  const template = { id: '00000000-0000-4000-8000-ffff00000001', name: 'CLT', version: 2 }
  if (requestId === exampleRequestIds.proposed) {
    return {
      request: request(requestId, 'Admissão · Benício Prado', null),
      template,
      steps: steps(null, {
        record: {
          status: 'awaiting_approval',
          note: 'Cadastro proposto. Falta o cargo e a data de início.',
        },
      }),
    }
  }
  const anchor = startDate()
  return {
    request: request(requestId, 'Admissão · Aurora Lins', anchor),
    template,
    steps: steps(anchor, {
      record: { status: 'done', note: 'Cadastro criado.' },
      contract: { status: 'done', note: 'Assinado no Signatree.' },
      first_week: {
        status: 'done',
        note: '4 reuniões marcadas. Café com a liderança passou para 11:30 porque Ícaro tinha outra reunião.',
        output: { meetings: meetings(anchor) },
      },
      proposal_email: {
        status: 'done',
        note: 'Aprovado e mandado por e-mail.',
        output: {
          draft:
            'Oi, Aurora! Que bom que você topou vir para a Árvore. Seguem os detalhes da proposta que combinamos na conversa:\n\nContratação: CLT\nSalário: {remuneracao}\n\nQualquer dúvida, é só responder este e-mail.',
          sentAt: isoAt(addDays(today(), -11), '15:20'),
        },
      },
      first_day_email: {
        status: 'awaiting_approval',
        note: 'E-mail pronto para Gente aprovar.',
        output: {
          draft: `Oi, Aurora! Falta pouco para você chegar. O seu primeiro dia é ${longDay(anchor)}, e a agenda está assim:\n\n${firstDayLines}\n\nO convite de cada conversa chega na sua agenda do Google.\n\nResponda este e-mail com uma foto sua, de rosto e com fundo claro. Ela vai para a sua assinatura de e-mail e para o Slack.\n\nQualquer dúvida, é só responder este e-mail. Até lá!`,
          sentAt: null,
          agenda: firstDayLines,
        },
      },
      work_email_email: {
        status: 'waiting',
        note: 'Aprovado. Sai na véspera, às 9h.',
        output: {
          draft:
            'Oi, Aurora! A sua conta da Árvore é aurora.lins@example.com. Para o primeiro acesso, entre no Google com esse e-mail, clique em "Esqueceu a senha?" e use o código que chega neste seu e-mail pessoal para criar a sua senha.\n\nNo primeiro acesso, ative a verificação em duas etapas do Google em até 3 dias: https://example.com/verificacao.',
          sentAt: null,
          approvedAt: isoAt(today(), '08:30'),
        },
      },
      equipment_email: {
        status: 'awaiting_approval',
        note: 'E-mail pronto para Gente aprovar.',
        output: {
          draft:
            'Oi, Aurora! O seu computador já está a caminho do endereço que você informou no cadastro.\n\nCódigo de rastreio: [cole aqui o código de rastreio]\nPrevisão de chegada: [cole aqui a data prevista]\n\nA senha do computador chega em separado, pelo time de TI.',
          sentAt: null,
          needsText: true,
        },
      },
      medical_exam_email: {
        status: 'awaiting_approval',
        note: 'E-mail pronto para o DP aprovar.',
        output: {
          draft:
            'Oi, Aurora! O próximo passo da sua admissão é o exame admissional. Você pode ir sem agendar:\n\nClínica Exemplo\nRua das Flores, 100, Centro\nDas 8h às 12h\n\nLeve um documento com foto. A clínica manda o resultado para dp@arvore.com.br e rh@superautor.com.br, e você não precisa mandar nada.\n\nQualquer dúvida, é só responder este e-mail.',
          sentAt: null,
        },
      },
      documents: {
        status: 'waiting',
        note: '6 de 7 documentos. Falta o comprovante de endereço dos últimos 3 meses.',
      },
      accounts: {
        status: 'waiting',
        note: 'Aprovado.',
        output: {
          draft: { title: 'Contas para Aurora Lins', body: 'Criar e-mail e Slack.' },
          sentAt: isoAt(anchor, '09:00'),
          refs: ['TI-241'],
        },
      },
      leader_brief: {
        status: 'waiting',
        note: 'Falta a liderança: nem o cadastro da pessoa nem o time dela têm. Escolha aqui, e o aviso sai sozinho para a liderança.',
        output: { missing: 'leader' },
      },
      access: { status: 'pending', note: null },
    }),
  }
}

export function recordExample(requestId: string = exampleRequestIds.arriving): RecordView {
  const arrivedName = arrivedNames[requestId]
  if (arrivedName) {
    const view = recordExample(exampleRequestIds.arriving)
    return {
      ...view,
      record: {
        ...view.record,
        name: arrivedName,
        preferredName: firstWord(arrivedName),
        workEmail: 'pessoa.nova@example.com',
        startDate: startedOn(requestId),
      },
    }
  }
  if (requestId === exampleRequestIds.proposed) {
    return {
      status: 'awaiting_approval',
      editable: true,
      record: {
        name: 'Benício Prado',
        preferredName: null,
        teamId: exampleTeamIds.engineering ?? null,
        leaderId: examplePeopleIds.igor ?? null,
        positionId: null,
        workEmail: 'benicio.prado@example.com',
        startDate: null,
      },
      missing: ['o cargo', 'a data de início'],
      personId: null,
    }
  }
  return {
    status: 'done',
    editable: false,
    record: {
      name: 'Aurora Lins',
      preferredName: 'Aurora',
      teamId: exampleTeamIds.data ?? null,
      leaderId: examplePeopleIds.icaro ?? null,
      positionId: positionId('Analista de Dados'),
      workEmail: 'aurora.lins@example.com',
      startDate: startDate(),
    },
    missing: [],
    personId: '00000000-0000-4000-8000-eeee00000001',
  }
}

export function documentsExample(requestId: string = exampleRequestIds.arriving): DocumentRow[] {
  const received = isoAt(addDays(today(), -3), '14:20')
  const collects = definitionSteps.find((step) => step.key === 'documents')?.collects ?? []
  return collects.map((document) => {
    if (requestId === exampleRequestIds.proposed)
      return { ...document, status: 'requested', issue: null, at: null }
    if (document.key === 'address_proof') {
      return {
        ...document,
        status: 'refused',
        issue: 'O documento está vencido. Mande um que esteja dentro da validade.',
        at: isoAt(today(), '09:10'),
      }
    }
    if (document.key === 'pis') return { ...document, status: 'unchecked', issue: null, at: received }
    return { ...document, status: 'received', issue: null, at: received }
  })
}

export function documentFileExample(requestId: string, key: string): DocumentFile {
  const document = documentsExample(requestId).find((row) => row.key === key)
  if (!document) return { status: 'missing' }
  if (document.tier === 'health') return { status: 'payroll_only' }
  return { status: 'ok', file: new Blob([`Arquivo de exemplo: ${document.name}`], { type: 'text/plain' }) }
}

export function journeyExample(): JourneyView {
  const sentAt = (days: number) => isoAt(addDays(today(), days), '09:00')
  return {
    messages: [
      {
        key: 'journey_day_one',
        name: 'Boas-vindas no dia da chegada',
        sentAt: sentAt(-4),
        text: 'Bom dia, Aurora! Hoje você chega na Árvore. A sua agenda de hoje já está no calendário: começa com o time de Gente, depois o DP e o café com Ícaro. Qualquer dúvida, é só responder aqui.',
      },
      {
        key: 'journey_racial_literacy',
        name: 'Letramento racial',
        sentAt: sentAt(-1),
        text: 'Oi, Aurora! Hoje tem a atividade de letramento racial, que faz parte da integração de todo mundo na Árvore. O convite já está no seu calendário.',
      },
    ],
    checkins: [
      {
        requestId: exampleRequestIds.arrived,
        key: 'journey_week_checkin',
        name: 'Check-in da primeira semana',
      },
    ],
    questions: checkinQuestions.map((question) => ({ ...question })),
  }
}
