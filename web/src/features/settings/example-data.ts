import { admissionStarters } from '../../../../src/admission/starters.js'
import type { DraftTest, FlowDefinition, Suggestion, Template, TemplateList } from './api.js'

export const exampleTemplateIds = {
  clt: '00000000-0000-4000-8000-ffff00000001',
  contractor: '00000000-0000-4000-8000-ffff00000002',
  offboarding: '00000000-0000-4000-8000-ffff00000003',
}

const savedAt = '2026-11-20T13:00:00.000Z'

const offboarding: FlowDefinition = {
  startsWith: 'request',
  anchor: 'request',
  planApprover: 'people_team',
  board: 'Gente',
  documents: [
    { title: 'Política de desligamento', body: 'Texto de exemplo.' },
    { title: 'Roteiro da conversa', body: 'Texto de exemplo.' },
  ],
  steps: [
    {
      key: 'conversation',
      name: 'Conversa de desligamento',
      detail: 'Liderança e Gente, presencial',
      day: 1,
      until: false,
      owner: 'leader',
      action: null,
      prepares: 'Sala, horário e roteiro',
      approval: null,
      collects: [],
      meetings: [],
    },
    {
      key: 'termination',
      name: 'Documentos e rescisão',
      detail: 'Aviso e termo',
      day: 1,
      until: true,
      owner: 'payroll',
      action: null,
      prepares: 'Cálculo pela folha',
      approval: 'payroll',
      collects: [],
      meetings: [],
    },
    {
      key: 'exit_interview',
      name: 'Entrevista de saída',
      detail: '30 min',
      day: 4,
      until: false,
      owner: 'people_team',
      action: null,
      prepares: 'Agenda e perguntas',
      approval: null,
      collects: [],
      meetings: [],
    },
  ],
}

const starter = (index: number) => admissionStarters[index]?.definition as FlowDefinition

const templates: Template[] = [
  {
    id: exampleTemplateIds.clt,
    kind: 'admission',
    name: 'CLT',
    versions: [
      { version: 2, definition: starter(0), savedAt, publishedAt: savedAt },
      { version: 1, definition: starter(0), savedAt, publishedAt: savedAt },
    ],
  },
  {
    id: exampleTemplateIds.contractor,
    kind: 'admission',
    name: 'PJ e estágio',
    versions: [{ version: 1, definition: starter(1), savedAt, publishedAt: savedAt }],
  },
  {
    id: exampleTemplateIds.offboarding,
    kind: 'offboarding',
    name: 'Sem justa causa',
    versions: [{ version: 1, definition: offboarding, savedAt, publishedAt: null }],
  },
]

export function templateListExample(): TemplateList {
  const kinds = ['hiring', 'admission', 'position_change', 'time_off', 'offboarding'] as const
  const active: Record<string, number> = { [exampleTemplateIds.clt]: 2 }
  return {
    kinds: kinds.map((kind) => ({
      kind,
      templates: templates
        .filter((template) => template.kind === kind)
        .map((template) => ({
          id: template.id,
          kind: template.kind,
          name: template.name,
          publishedVersion: template.versions.find((version) => version.publishedAt)?.version ?? null,
          draftVersion: template.versions[0]?.publishedAt ? null : (template.versions[0]?.version ?? null),
          activeRequests: active[template.id] ?? 0,
        })),
      actions:
        kind === 'admission'
          ? [
              { key: 'draft_record', name: 'Propor o cadastro' },
              { key: 'request_documents', name: 'Pedir e conferir os documentos' },
              { key: 'schedule_meetings', name: 'Marcar a primeira semana' },
              { key: 'send_welcome', name: 'Mandar as boas-vindas' },
              { key: 'prepare_access', name: 'Acompanhar os acessos' },
              { key: 'complete_admission', name: 'Concluir a admissão' },
            ]
          : [],
    })),
  }
}

export function templateExample(id: string): Template {
  const template = templates.find((candidate) => candidate.id === id)
  if (!template) throw new Error('unknown example template')
  return structuredClone(template)
}

export function suggestionsExample(id: string): Suggestion[] {
  if (id !== exampleTemplateIds.clt) return []
  const definition = structuredClone(starter(0))
  const contract = definition.steps.find((step) => step.key === 'contract')
  if (contract) contract.day = -14
  return [
    {
      text: 'Gente mandou o contrato antes do prazo em 3 das 4 últimas admissões. Passar para 14 dias antes?',
      definition,
    },
  ]
}

export function testExample(): DraftTest[] {
  return [
    {
      requestId: '00000000-0000-4000-8000-dddd00000001',
      title: 'Admissão · Aurora Lins',
      plan: {
        summary: 'Segue o modelo inteiro; a data de início já está no cadastro.',
        missing: [],
        skipped: [],
      },
      steps: [],
    },
  ]
}
