import { admissionStarters } from '../../../../src/admission/starters.js'
import { addDays, type FlowStepDefinition } from '../../../../src/flows/model.js'
import { exampleOrg, examplePeopleIds, exampleTeamIds } from '../../../../src/org/fixtures.js'
import type {
  AdmissionRequest,
  BookedMeeting,
  DocumentFile,
  DocumentRow,
  RecordView,
  RequestView,
  StepView,
} from './api.js'

export const exampleRequestIds = {
  arriving: '00000000-0000-4000-8000-dddd00000001',
  proposed: '00000000-0000-4000-8000-dddd00000002',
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

const at = (date: string, time: string) => `${date}T${time}:00-03:00`

const isoAt = (date: string, time: string) => new Date(at(date, time)).toISOString()

function request(id: string, title: string, anchorDate: string | null): AdmissionRequest {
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
  }
}

export function admissionListExample(): { requests: AdmissionRequest[] } {
  return {
    requests: [
      request(exampleRequestIds.arriving, 'Admissão · Aurora Lins', startDate()),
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
      dueDate: anchor ? addDays(anchor, definition.day) : null,
      canAct: true,
      canDecide: definition.approval !== null,
    }
  })
}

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

export function admissionViewExample(requestId: string): RequestView {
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
      documents: {
        status: 'waiting',
        note: 'Documentos, 6 de 7; falta Comprovante de endereço dos últimos 3 meses',
      },
      welcome: { status: 'pending', note: null },
      access: { status: 'pending', note: null },
    }),
  }
}

export function recordExample(requestId: string = exampleRequestIds.arriving): RecordView {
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
