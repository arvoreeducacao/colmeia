import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { type AgentActionLog, runAgentStep } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import { FieldReadDenied, familyField } from '../core/fields.js'
import { isSelectable, positionWithSeniority } from '../core/positions.js'
import type { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import {
  type ActionContext,
  type ActionResult,
  type FlowEngine,
  FlowError,
  type KindAgent,
  requestRef,
} from '../flows/engine.js'
import { addDays, type CollectedDocument, type FlowRequest, type FlowStep } from '../flows/model.js'
import type { Hire, RecruitingHires } from '../recruiting/hires.js'
import type { Calendar } from '../recruiting/ports.js'
import { currentTheme } from '../theme/index.js'
import {
  type CompanyRegistration,
  type ContractFacts,
  contractVariables,
  EQUIPMENT_TO_CONFIRM,
  formatAddress,
  formatZipCode,
  missingForContract,
  salaryCents,
  signingCompany,
  validCnpj,
  type Witness,
} from './contract.js'
import {
  decodeFile,
  documentCheckPrompt,
  documentCheckSchema,
  documentCheckSystem,
  encodeFile,
  issueOf,
  issueText,
  linkExpired,
  linkMatches,
  linkPath,
  MAX_FILE_BYTES,
  readLink,
  sniffMediaType,
  validCpf,
  validNationalId,
  validPis,
} from './documents.js'
import { type Company, companyFacts, companyOf } from './journey.js'
import {
  type AdmissionRecord,
  accessOutputSchema,
  applicationOf,
  type BookedMeeting,
  type DocumentState,
  type DocumentsOutput,
  documentsOutputSchema,
  meetingsOutputSchema,
  parseOutput,
  type RecordOutput,
  recordGapSchema,
  recordOutputSchema,
  recordPatchSchema,
  satisfied,
} from './model.js'
import {
  applyFix,
  listPt,
  missingOf,
  proposeRecord,
  recordFixSchema,
  recordNote,
  recordPrompt,
  recordSystem,
  workEmailFor,
} from './record.js'
import { type ContractKind, type Signatree, SignatreeError } from './signatree.js'
import { admissionStarters } from './starters.js'
import { dayLabel, localClock, localDate, zonedTime } from './time.js'

export type AccessItem = { systemId: string; name: string }

export type PendingAccess = AccessItem & {
  state?: 'open' | 'running' | 'done' | 'error'
  error?: string | null
}

export type AccessState = {
  personAccess(personId: string): Promise<{ pending: PendingAccess[]; granted: AccessItem[] }>
  openTasks?(personId: string): Promise<void>
  openTasksFor?(personId: string): Promise<{ action: 'grant' | 'revoke' }[]>
  runGrants?(personId: string): Promise<unknown>
  signUpSystems?: readonly string[]
}

const isGoogle = (item: AccessItem) => /google/i.test(`${item.systemId} ${item.name}`)

const googleFirst = (a: AccessItem, b: AccessItem) =>
  Number(isGoogle(b)) - Number(isGoogle(a)) || a.name.localeCompare(b.name, 'pt-BR')

export type DirectHire = {
  name: string
  email: string
  phone: string | null
  title: string
  contract: 'clt' | 'pj' | 'internship' | 'temporary'
  positionId: string | null
  seniorityId?: string | null
  startDate: string | null
  teamId: string | null
  teamName: string | null
  hiringManagerId: string
  requestedBy: string
}

const directHireSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.email().max(200),
  phone: z
    .string()
    .trim()
    .max(30)
    .regex(/^\+?[\d\s().-]{10,}$/)
    .nullish(),
  title: z.string().trim().min(2).max(120),
  positionId: z.uuid().nullish(),
  seniorityId: z.uuid().nullish(),
  contract: z.enum(['clt', 'pj', 'internship', 'temporary']),
  startDate: z.iso.date().nullish(),
  leaderId: z.uuid(),
})

const selectablePositions = async (core: CoreStore) => (await core.listPositions()).filter(isSelectable)
const selectableSeniorities = async (core: CoreStore) =>
  (await core.listSeniorities()).filter((seniority) => !seniority.archived)

export type AdmissionDeps = {
  directHire?: (input: DirectHire) => Promise<{ applicationId: string }>
  engine: FlowEngine
  core: CoreStore
  hires: RecruitingHires
  calendar: Calendar
  gateway: ModelGateway
  actions: AgentActionLog
  linkSecret: string
  baseUrl: string
  emailDomain: string | null
  access?: AccessState
  signatree?: {
    client: Signatree
    templates: Partial<Record<ContractKind, string>>
    areaId?: string | null
    companySigners?: Partial<Record<Company, string>>
    witnesses?: string[]
  }
  documentsWhatsApp?: boolean
  documentsTemplate?: string | null
  now?: () => Date
  timeZone?: string
}

export type AdmissionErrorCode = 'not_found' | 'forbidden' | 'invalid_state' | 'invalid_input' | 'closed'

export class AdmissionError extends Error {
  constructor(
    readonly code: AdmissionErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'AdmissionError'
  }
}

export type DocumentRow = CollectedDocument & DocumentState

export type LinkPage = {
  firstName: string
  open: boolean
  dueDate: string | null
  cpfNumber: { tail: string | null } | 'missing' | null
  documents: DocumentRow[]
}

const AGENT = 'admission'
const contractOutputSchema = z.object({
  manual: z.boolean(),
  templateId: z.string().optional(),
  envelopeId: z.string().optional(),
  draftedAt: z.string().optional(),
  sentAt: z.string().optional(),
})
const CONTRACT_RETRY = 6 * 60 * 60 * 1000
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const contractLabels: Record<NonNullable<Hire['contract']>, string> = {
  clt: 'CLT',
  pj: 'PJ',
  internship: 'estágio',
  temporary: 'temporário',
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name
const managerRoles = new Set(['people_team', 'admin'])
const byAction = (steps: readonly FlowStep[], action: string) =>
  steps.find((step) => step.definition.action === action)

const feedbackKeysSchema = z.object({ keys: z.array(z.string()) })

export function documentReference(name: string): string {
  const [first = '', ...rest] = name.trim().split(/\s+/)
  const acronym = first.length > 1 && first === first.toUpperCase()
  const word = acronym ? first : first.charAt(0).toLowerCase() + first.slice(1)
  const article = !acronym && /a$/i.test(first) ? 'a' : 'o'
  return [article, word, ...rest].join(' ')
}

export const CPF_DOCUMENT = 'cpf'
const ADDRESS_DOCUMENT = 'address_proof'
const COMPANY_DOCUMENT = 'company_document'
const EQUIPMENT_DEFAULT_DETAIL = 'o computador e o que mais o cargo usa'

function companyRegistration(
  read: z.infer<typeof documentCheckSchema>['company'],
): CompanyRegistration | null {
  if (!read) return null
  const cnpj = validCnpj(read.cnpj)
  const zipCode = formatZipCode(read.zipCode)
  const state = read.state.trim().toUpperCase()
  const legalName = read.legalName.trim()
  const street = read.street.trim().replace(/[\s,]+$/, '')
  const city = read.city.trim()
  if (!cnpj || !zipCode || !/^[A-Z]{2}$/.test(state) || legalName.length < 3 || street.length < 5 || !city)
    return null
  return { legalName, cnpj, street, zipCode, city, state }
}
export const CPF_NUMBER = 'cpf_number'

export const asksCpf = (documents: readonly CollectedDocument[]) =>
  documents.some((document) => document.key === CPF_DOCUMENT)

export const cpfNumberMissing = (output: DocumentsOutput, documents: readonly CollectedDocument[]) =>
  asksCpf(documents) && !output.cpf?.number

export const effectiveDocuments = (
  output: DocumentsOutput,
  documents: readonly CollectedDocument[],
): CollectedDocument[] =>
  documents.map((document) =>
    document.key === CPF_DOCUMENT ? { ...document, required: !output.cpf?.shownOnId } : document,
  )

function missingItems(output: DocumentsOutput, collects: readonly CollectedDocument[]): string[] {
  return [
    ...(cpfNumberMissing(output, collects) ? ['o número do CPF'] : []),
    ...effectiveDocuments(output, collects)
      .filter((document) => document.required && !satisfied(output.documents[document.key]))
      .map((document) => documentReference(document.name)),
  ]
}

export function documentsProgress(output: DocumentsOutput, collects: readonly CollectedDocument[]): string {
  const documents = effectiveDocuments(output, collects)
  const done = documents.filter((document) => satisfied(output.documents[document.key])).length
  const missing = missingItems(output, collects)
  const unchecked = documents.filter(
    (document) => output.documents[document.key]?.status === 'unchecked',
  ).length
  return [
    `${done} de ${documents.length} documentos.`,
    missing.length ? `${missing.length === 1 ? 'Falta' : 'Faltam'} ${listPt(missing)}.` : null,
    unchecked ? `${unchecked} ${unchecked === 1 ? 'está' : 'estão'} sem a conferência da IA.` : null,
  ]
    .filter(Boolean)
    .join(' ')
}

export const requiredDone = (output: DocumentsOutput, collects: readonly CollectedDocument[]) =>
  !cpfNumberMissing(output, collects) &&
  effectiveDocuments(output, collects).every(
    (document) => !document.required || satisfied(output.documents[document.key]),
  )

function completionEventId(requestId: string): string {
  const hex = createHash('sha256').update(`admission_completed:${requestId}`).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

export class AdmissionService {
  readonly timeZone: string
  private readonly now: () => Date

  constructor(private readonly deps: AdmissionDeps) {
    this.now = deps.now ?? (() => new Date())
    this.timeZone = deps.timeZone ?? 'America/Sao_Paulo'
  }

  agent(): KindAgent {
    return {
      kind: 'admission',
      starters: admissionStarters,
      subject: (request) => this.describe(request),
      actions: [
        {
          key: 'draft_record',
          name: 'Propor o cadastro',
          run: (ctx) => this.draftRecord(ctx),
          approved: (ctx) => this.createPerson(ctx),
        },
        {
          key: 'request_documents',
          name: 'Pedir e conferir os documentos',
          run: (ctx) => this.requestDocuments(ctx),
        },
        {
          key: 'schedule_meetings',
          name: 'Marcar a primeira semana',
          run: (ctx) => (ctx.step.approval ? this.planMeetings(ctx) : this.scheduleMeetings(ctx)),
          approved: (ctx) => this.scheduleMeetings(ctx),
        },
        {
          key: 'send_welcome',
          name: 'Mandar as boas-vindas',
          run: (ctx) => (ctx.step.approval ? this.draftWelcome(ctx) : this.sendWelcome(ctx)),
          approved: (ctx) => this.sendWelcome(ctx),
        },
        {
          key: 'follow_medical_exam',
          name: 'Acompanhar o exame admissional',
          run: (ctx) => this.followMedicalExam(ctx),
          approved: async () => ({ note: 'O DP conferiu e aprovou o ASO.' }),
        },
        {
          key: 'draft_signature',
          name: 'Montar a assinatura de e-mail',
          run: (ctx) => this.draftSignature(ctx),
          approved: async () => ({ note: 'Assinatura aprovada por Gente.' }),
        },
        {
          key: 'send_contract',
          name: 'Mandar o contrato pelo Signatree',
          run: (ctx) => (ctx.step.approval ? this.draftContract(ctx) : this.followContract(ctx)),
          approved: (ctx) => this.sendContract(ctx),
        },
        { key: 'prepare_access', name: 'Acompanhar os acessos', run: (ctx) => this.followAccess(ctx) },
        ...(this.deps.access
          ? [
              {
                key: 'request_accounts',
                name: 'Abrir e acompanhar as contas das ferramentas',
                run: (ctx: ActionContext) => this.followAccounts(ctx),
              },
            ]
          : []),
        { key: 'complete_admission', name: 'Concluir a admissão', run: (ctx) => this.complete(ctx) },
      ],
    }
  }

  async startFromHire(applicationId: string, hiredBy: string): Promise<FlowRequest | undefined> {
    const hire = await this.deps.hires.hire(applicationId)
    if (!hire) return undefined
    const contract = hire.contract ? `, ${contractLabels[hire.contract]}` : ''
    return this.deps.engine.start({
      kind: 'admission',
      subjectRef: `application:${applicationId}`,
      personId: null,
      title: `Admissão · ${hire.candidateName}`,
      text: `Contratação de ${hire.candidateName} para a vaga ${hire.openingTitle}${contract}.`,
      requestedBy: hiredBy,
      source: 'event',
    })
  }

  listen(events: CoreStore['events']): void {
    events.on('timeline.appended', (event) => {
      if (event.type !== 'access_granted') return
      this.accessChanged(event.personId).catch((error: unknown) =>
        console.error('admission access wake failed', error instanceof Error ? error.message : error),
      )
    })
  }

  private async accessChanged(personId: string): Promise<void> {
    for (const request of await this.deps.engine.openOfPerson('admission', personId)) {
      const steps = await this.deps.engine.stepsOf(request.id)
      for (const action of ['request_accounts', 'prepare_access', 'schedule_meetings']) {
        const step = byAction(steps, action)
        if (step?.status === 'waiting') await this.deps.engine.wake(request.id, step.key)
      }
    }
  }

  private async describe(request: FlowRequest): Promise<string> {
    const applicationId = applicationOf(request.subjectRef)
    const hire = applicationId ? await this.deps.hires.hire(applicationId) : undefined
    if (!hire) return request.requestText
    const contract = hire.contract ? `, contract ${hire.contract}` : ''
    return `${hire.candidateName} was hired for the opening "${hire.openingTitle}"${contract}.`
  }

  private async requireHire(request: FlowRequest): Promise<Hire & { applicationId: string }> {
    const applicationId = applicationOf(request.subjectRef)
    if (!applicationId) throw new Error('the admission has no application')
    const hire = await this.deps.hires.hire(applicationId)
    if (!hire) throw new Error('the hired application is gone')
    return hire
  }

  private contractTemplate(hire: Hire): string | null {
    const signatree = this.deps.signatree
    if (!signatree || !hire.contract) return null
    return signatree.templates[hire.contract] ?? null
  }

  private async contractFacts(request: FlowRequest) {
    const hire = await this.requireHire(request)
    const person = await this.requirePerson(request)
    const [positions, teams] = await Promise.all([this.deps.core.listPositions(), this.deps.core.listTeams()])
    return {
      hire,
      person,
      position: positions.find((item) => item.id === person.positionId)?.title ?? hire.openingTitle,
      team: teams.find((item) => item.id === person.teamId)?.name ?? null,
      company: companyOf(person.workEmail),
    }
  }

  private manualContract(note: string): ActionResult {
    return { status: 'done', note, output: { manual: true } }
  }

  private async peopleByEmail(emails: readonly string[]): Promise<Person[]> {
    if (emails.length === 0) return []
    const everyone = await this.deps.core.listPeople()
    return emails
      .map((email) => everyone.find((item) => item.workEmail.toLowerCase() === email))
      .filter((item): item is Person => Boolean(item && item.status !== 'offboarded'))
  }

  private async readForContract(personId: string, field: string): Promise<string | null> {
    return this.deps.core.readFieldAsAgent(AGENT, personId, field, 'admission_contract')
  }

  private async witnessesForContract(): Promise<Witness[]> {
    const people = await this.peopleByEmail(this.deps.signatree?.witnesses ?? [])
    return people.slice(0, 2).map((item) => ({ name: item.name }))
  }

  private async draftContract(ctx: ActionContext): Promise<ActionResult> {
    const signatree = this.deps.signatree
    const { hire, person, position, team, company } = await this.contractFacts(ctx.request)
    if (!signatree)
      return this.manualContract(
        'O Signatree ainda não está ligado na Colmeia. Mande o contrato pelo Signatree e aprove esta etapa quando a pessoa assinar.',
      )
    if (hire.contract === 'internship')
      return this.manualContract(
        'Contrato de estágio é feito pela NUBE, na plataforma dela. Aprove esta etapa quando a pessoa assinar lá.',
      )
    const templateId = this.contractTemplate(hire)
    const kind = hire.contract === 'clt' || hire.contract === 'pj' ? hire.contract : null
    if (!templateId || !kind)
      return this.manualContract(
        'Não há modelo de contrato no Signatree para este tipo de contratação. Mande o contrato pelo Signatree e aprove esta etapa quando a pessoa assinar.',
      )
    if (kind === 'clt' && company !== 'Leitura')
      return this.manualContract(
        `O modelo CLT do Signatree é da ${companyFacts.Leitura.name}. Mande o contrato da ${companyFacts[company].name} pelo Signatree e aprove esta etapa quando a pessoa assinar.`,
      )
    if (!hire.email)
      return this.manualContract(
        'A candidatura não tem e-mail para receber o contrato. Mande o contrato pelo Signatree e aprove esta etapa quando a pessoa assinar.',
      )
    const signedFor = signingCompany(kind, company)
    const signerEmail = signatree.companySigners?.[signedFor]
    const [signer] = await this.peopleByEmail(signerEmail ? [signerEmail] : [])
    if (!signer)
      return this.manualContract(
        `Falta dizer na Colmeia quem assina o contrato pela ${companyFacts[signedFor].name}. Mande o contrato pelo Signatree e aprove esta etapa quando a pessoa assinar.`,
      )
    const [cpf, address, salary, documents, leader, witnesses] = await Promise.all([
      this.readForContract(person.id, 'cpf'),
      this.readForContract(person.id, 'address'),
      this.readForContract(person.id, 'salary'),
      this.documentsOutputOf(ctx.request.id),
      this.deps.core.getPerson(hire.hiringManagerId),
      kind === 'pj' ? this.witnessesForContract() : Promise.resolve([]),
    ])
    const facts: Partial<ContractFacts> = {
      personName: person.name,
      cpf: cpf ?? undefined,
      address: address ?? undefined,
      salaryCents: salary ? (salaryCents(salary) ?? undefined) : undefined,
      position,
      scope: team ?? position,
      startDate: ctx.request.anchorDate ?? undefined,
      today: localDate(ctx.now, this.timeZone),
      equipment: await this.equipmentForContract(ctx.request.id),
      leaderName: leader?.name ?? '',
      company: documents?.company ?? null,
      witnesses,
    }
    const missing = missingForContract(kind, facts)
    if (missing.length > 0)
      return {
        status: 'waiting',
        wakeAt: new Date(ctx.now.getTime() + CONTRACT_RETRY),
        note: `O contrato sai quando a Colmeia tiver ${listPt(missing)}. Os documentos da pessoa trazem o CPF${kind === 'pj' ? ' e o Cartão CNPJ' : ' e o endereço'}.`,
      }
    const variables = contractVariables(kind, facts as ContractFacts)
    const reference = `admission:${ctx.request.id}`
    const own = kind === 'clt' ? 'employee' : 'contractor'
    const witnessPeople = kind === 'pj' ? await this.peopleByEmail(signatree.witnesses ?? []) : []
    try {
      const created = await signatree.client.create(
        {
          title: `Contrato ${contractLabels[kind]} de ${person.name}`,
          templateId,
          areaId: signatree.areaId ?? null,
          variables,
          recipients: [
            { name: person.name, email: hire.email, role: 'signer', templateRole: own, routingOrder: 1 },
            {
              name: signer.name,
              email: signer.workEmail,
              role: 'signer',
              templateRole: 'company',
              routingOrder: 2,
            },
            ...witnessPeople.slice(0, 2).map((item, index) => ({
              name: item.name,
              email: item.workEmail,
              role: 'witness' as const,
              templateRole: index === 0 ? 'first_witness' : 'second_witness',
              routingOrder: 3,
            })),
          ],
          externalReference: reference,
        },
        `${reference}:draft:${createHash('sha256')
          .update(JSON.stringify([templateId, variables]))
          .digest('hex')
          .slice(0, 24)}`,
      )
      const start = dayLabel(facts.startDate as string, this.timeZone)
      return {
        status: 'done',
        note: [
          `Contrato ${contractLabels[kind]} pronto no Signatree: ${position}, início ${start}.`,
          `Quem assina: ${person.name} (${hire.email}), depois ${signer.name} pela ${companyFacts[signedFor].name}${witnessPeople.length > 0 ? `, com ${witnessPeople.map((item) => item.name).join(' e ')} de testemunhas` : ''}.`,
          `Confira o texto preenchido antes de aprovar: ${signatree.client.panelUrl(created.id)}`,
          ...(kind === 'clt' && facts.equipment === EQUIPMENT_TO_CONFIRM
            ? ['O equipamento ficou "a definir pelo DP": corrija no Signatree antes de aprovar.']
            : []),
          'Ao aprovar, a Colmeia manda o contrato e acompanha a assinatura.',
        ].join('\n'),
        output: { manual: false, templateId, envelopeId: created.id, draftedAt: ctx.now.toISOString() },
      }
    } catch (error) {
      if (error instanceof SignatreeError)
        return {
          status: 'waiting',
          wakeAt: new Date(ctx.now.getTime() + CONTRACT_RETRY),
          note: `O Signatree não aceitou o contrato (${error.step}, ${error.status}). A Colmeia tenta de novo em 6 horas.`,
        }
      throw error
    }
  }

  private async documentsOutputOf(requestId: string): Promise<DocumentsOutput | null> {
    const step = byAction(await this.deps.engine.stepsOf(requestId), 'request_documents')
    return step ? parseOutput(documentsOutputSchema, step.output) : null
  }

  private async equipmentForContract(requestId: string): Promise<string> {
    const step = byAction(await this.deps.engine.stepsOf(requestId), 'request_equipment')
    const detail = step?.definition.detail?.trim()
    return detail && detail !== EQUIPMENT_DEFAULT_DETAIL ? detail : EQUIPMENT_TO_CONFIRM
  }

  private async sendContract(ctx: ActionContext): Promise<Partial<ActionResult> | undefined> {
    const signatree = this.deps.signatree
    const draft = parseOutput(contractOutputSchema, ctx.step.output)
    if (!signatree || !draft || draft.manual || !draft.envelopeId)
      return { note: 'Gente confirmou que a pessoa assinou o contrato.' }
    if (draft.sentAt) return { status: 'waiting', wakeAt: ctx.now, output: draft }
    try {
      const sent = await signatree.client.send(draft.envelopeId, `admission:${ctx.request.id}:send`)
      return {
        status: 'waiting',
        wakeAt: new Date(ctx.now.getTime() + HOUR),
        note: 'Contrato mandado pelo Signatree. Esperando a assinatura.',
        output: { ...draft, envelopeId: sent.id, sentAt: ctx.now.toISOString() },
      }
    } catch (error) {
      if (error instanceof SignatreeError)
        throw new FlowError(
          'invalid_state',
          `the contract could not be sent (${error.step}, ${error.status})`,
        )
      throw error
    }
  }

  private async followContract(ctx: ActionContext): Promise<ActionResult> {
    const signatree = this.deps.signatree
    const draft = parseOutput(contractOutputSchema, ctx.step.output)
    if (!signatree || !draft?.envelopeId) {
      return {
        status: 'waiting',
        wakeAt: null,
        note: 'Esperando Gente confirmar que o contrato foi assinado.',
      }
    }
    const envelope = await signatree.client.get(draft.envelopeId)
    if (envelope.state === 'completed') {
      const at = envelope.completedAt ? dayLabel(envelope.completedAt.slice(0, 10), this.timeZone) : 'agora'
      return { status: 'done', note: `Contrato assinado no Signatree (${at}).`, output: draft }
    }
    if (envelope.state === 'declined' || envelope.state === 'voided' || envelope.state === 'expired') {
      const why = { declined: 'foi recusado', voided: 'foi cancelado', expired: 'venceu sem assinatura' }[
        envelope.state
      ]
      return {
        status: 'waiting',
        wakeAt: null,
        note: `O contrato ${why} no Signatree. Gente resolve no Signatree e conclui esta etapa quando a pessoa assinar.`,
        output: draft,
      }
    }
    return {
      status: 'waiting',
      wakeAt: new Date(ctx.now.getTime() + HOUR),
      note: 'Contrato no Signatree. Esperando a assinatura.',
      output: draft,
    }
  }

  private async requirePerson(request: FlowRequest) {
    if (!request.personId) throw new Error('the record is not approved yet')
    const person = await this.deps.core.getPerson(request.personId)
    if (!person) throw new Error('the person of the admission is gone')
    return person
  }

  private async draftRecord(ctx: ActionContext): Promise<ActionResult> {
    const { core, gateway, actions, emailDomain } = this.deps
    const hire = await this.requireHire(ctx.request)
    const previous = parseOutput(recordOutputSchema, ctx.step.output)
    const [people, positions, seniorities, teams] = await Promise.all([
      core.listPeople(),
      selectablePositions(core),
      selectableSeniorities(core),
      core.listTeams(),
    ])
    let record = proposeRecord({
      hire,
      people,
      positions,
      teams,
      domain: emailDomain,
      previous: previous?.record ?? null,
    })
    let fixFailed = false
    if (ctx.step.feedback || ctx.lessons.length) {
      try {
        const fix = await runAgentStep(gateway, actions, {
          agent: AGENT,
          action: 'draft_record',
          subjectRef: requestRef(ctx.request.id),
          recordedInput: { feedback: ctx.step.feedback, lessons: ctx.lessons.length },
          call: {
            feature: 'admission_record',
            system: recordSystem,
            prompt: recordPrompt({
              record,
              openingTitle: hire.openingTitle,
              teams,
              positions,
              seniorities,
              leaders: people.filter((person) => person.status !== 'offboarded'),
              feedback: ctx.step.feedback,
              lessons: ctx.lessons,
            }),
            schema: recordFixSchema,
            effort: 'low',
          },
        })
        const before = record
        record = applyFix(
          record,
          fix,
          {
            teams: new Set(teams.map((team) => team.id)),
            positions: new Set(positions.map((position) => position.id)),
            seniorities: new Set(seniorities.map((seniority) => seniority.id)),
            people: new Set(people.map((person) => person.id)),
          },
          emailDomain,
        )
        if (!fix.workEmailLocalPart && emailDomain && record.preferredName !== before.preferredName) {
          const taken = new Set(people.map((person) => person.workEmail.toLowerCase()))
          record = {
            ...record,
            workEmail: workEmailFor(record.name, emailDomain, taken, record.preferredName),
          }
        }
      } catch {
        fixFailed = true
      }
    }
    const missing = missingOf(record)
    const output: RecordOutput = {
      applicationId: hire.applicationId,
      record,
      missing,
      personId: previous?.personId ?? null,
      approvedBy: null,
    }
    return {
      status: 'done',
      note: `${recordNote(missing)}${fixFailed ? ' A IA não conseguiu aplicar a correção: confira antes de aprovar.' : ''}`,
      output,
      title: `Admissão · ${record.name}`,
    }
  }

  private async createPerson(ctx: ActionContext & { approverId: string }): Promise<Partial<ActionResult>> {
    const { core } = this.deps
    const output = parseOutput(recordOutputSchema, ctx.step.output)
    if (!output) throw new FlowError('invalid_state', 'the record proposal is missing')
    const { record } = output
    const blocking = missingOf(record).filter(
      (label) => label === 'o e-mail de trabalho' || label === 'a data de início',
    )
    if (blocking.length) {
      throw new FlowError('invalid_input', `the record needs ${blocking.join(' and ')} before the approval`)
    }
    const personId = output.personId ?? randomUUID()
    const workEmail = (record.workEmail as string).toLowerCase()
    const clash = (await core.listPeople()).find(
      (person) => person.id !== personId && person.workEmail.toLowerCase() === workEmail,
    )
    if (clash) throw new FlowError('invalid_input', 'the work e-mail belongs to someone else')
    await core.upsertPerson({
      id: personId,
      name: record.name,
      preferredName: record.preferredName,
      workEmail,
      positionId: record.positionId,
      teamId: record.teamId,
      leaderId: record.leaderId,
      status: 'candidate_hired',
      startDate: record.startDate,
      endDate: null,
      seniorityId: record.seniorityId,
    })
    const hire = await this.deps.hires.hire(output.applicationId)
    if (hire?.email) await core.writeField(personId, 'personal_email', hire.email)
    if (hire?.phone) await core.writeField(personId, 'phone', hire.phone)
    return {
      personId,
      anchorDate: record.startDate,
      title: `Admissão · ${record.name}`,
      note: 'Cadastro criado.',
      output: { ...output, record: { ...record, workEmail }, personId, approvedBy: ctx.approverId },
    }
  }

  private linkUrl(requestId: string, version: number): string {
    return `${this.deps.baseUrl.replace(/\/$/, '')}/public/admission/${linkPath(this.deps.linkSecret, requestId, version)}`
  }

  private documentsOf(step: FlowStep): DocumentsOutput {
    const parsed = parseOutput(documentsOutputSchema, step.output) ?? {
      linkVersion: 1,
      sentAt: null,
      remindedAt: null,
      answered: null,
      documents: {},
    }
    const documents = { ...parsed.documents }
    for (const document of step.definition.collects) {
      documents[document.key] ??= { status: 'requested', issue: null, at: null }
    }
    return { ...parsed, documents }
  }

  private async requestDocuments(ctx: ActionContext): Promise<ActionResult> {
    const { hires } = this.deps
    const documents = ctx.step.definition.collects
    if (!documents.length) return { status: 'done', note: 'O modelo não pede documentos.' }
    const person = await this.requirePerson(ctx.request)
    const hire = await this.requireHire(ctx.request)
    const output = this.documentsOf(ctx.step)
    const at = ctx.now.toISOString()
    const name = firstName(person.preferredName ?? person.name)
    const link = this.linkUrl(ctx.request.id, output.linkVersion)
    const subject = 'Documentos da sua admissão'
    const feedback = ctx.step.feedback
    if (feedback && output.answered !== feedback) {
      const keys = await this.keysToResend(ctx, documents, feedback)
      for (const key of keys) {
        output.documents[key] = { status: 'refused', issue: feedback.slice(0, 280), at }
      }
      const names = documents
        .filter((document) => keys.includes(document.key))
        .map((document) => document.name)
      await hires.message(hire.applicationId, {
        subject,
        body: [
          `Oi, ${name}! O time de Gente conferiu os seus documentos e pediu: ${feedback}`,
          names.length ? `Mande de novo: ${listPt(names)}.` : null,
          `É só usar o mesmo link: ${link}`,
        ]
          .filter(Boolean)
          .join('\n\n'),
      })
      output.answered = feedback
      output.remindedAt = at
      return this.waitingForDocuments(ctx, output)
    }
    if (requiredDone(output, documents)) {
      return { status: 'done', note: documentsProgress(output, documents), output }
    }
    if (!output.sentAt) {
      const due = ctx.step.dueDate ? ` até ${dayLabel(ctx.step.dueDate, this.timeZone)}` : ''
      await hires.message(hire.applicationId, {
        whatsapp: this.documentsWhatsApp(name, link, 'first', (await currentTheme()).name),
        subject,
        body: [
          `Oi, ${name}! Que bom ter você com a gente. Para a sua admissão, mande estes documentos pelo link abaixo${due}:`,
          [
            ...(asksCpf(documents) ? ['- Número do CPF'] : []),
            ...documents.map((document) =>
              document.key === CPF_DOCUMENT
                ? `- ${document.name} (só se o RG ou a CNH não mostram o número)`
                : `- ${document.name}${document.required ? '' : ' (se tiver)'}`,
            ),
          ].join('\n'),
          link,
          'O link é só seu: não compartilhe. Cada documento pode ser uma foto nítida ou um PDF.',
        ].join('\n\n'),
      })
      output.sentAt = at
    } else if (ctx.now.getTime() - Date.parse(output.remindedAt ?? output.sentAt) >= 2 * DAY - HOUR) {
      const missing = missingItems(output, documents)
      await hires.message(hire.applicationId, {
        whatsapp: this.documentsWhatsApp(name, link, 'reminder', (await currentTheme()).name),
        subject,
        body: `Oi, ${name}! Ainda falta ${listPt(missing)}. É só mandar pelo link: ${link}`,
      })
      output.remindedAt = at
    }
    return this.waitingForDocuments(ctx, output)
  }

  private documentsWhatsApp(name: string, link: string, moment: 'first' | 'reminder', orgName: string) {
    if (!this.deps.documentsWhatsApp) return undefined
    const template = this.deps.documentsTemplate
      ? { name: this.deps.documentsTemplate, language: 'pt_BR', params: [name, link] }
      : null
    const text =
      moment === 'first'
        ? `Oi, ${name}! Aqui é do time de Gente da ${orgName}. Para a sua admissão, mande os seus documentos por este link: ${link} Também mandamos a lista no seu e-mail.`
        : `Oi, ${name}! Ainda faltam documentos da sua admissão. É só mandar por este link: ${link}`
    return { text, template }
  }

  private waitingForDocuments(ctx: ActionContext, output: DocumentsOutput): ActionResult {
    return {
      status: 'waiting',
      note: documentsProgress(output, ctx.step.definition.collects),
      output,
      wakeAt: new Date(ctx.now.getTime() + 2 * DAY),
    }
  }

  private async keysToResend(
    ctx: ActionContext,
    documents: readonly CollectedDocument[],
    feedback: string,
  ): Promise<string[]> {
    try {
      const { keys } = await runAgentStep(this.deps.gateway, this.deps.actions, {
        agent: AGENT,
        action: 'documents_feedback',
        subjectRef: requestRef(ctx.request.id),
        recordedInput: { feedback },
        call: {
          feature: 'admission_documents_feedback',
          system:
            'The people team reviewed the documents of a new hire and asked for changes. Return the keys of the documents the person must send again, only from the list.',
          prompt: JSON.stringify({
            documents: documents.map((document) => ({ key: document.key, name: document.name })),
            feedback,
          }),
          schema: feedbackKeysSchema,
          effort: 'low',
        },
      })
      const known = new Set(documents.map((document) => document.key))
      return [...new Set(keys)].filter((key) => known.has(key))
    } catch {
      return []
    }
  }

  private async openLink(link: string) {
    const parsed = readLink(link)
    if (!parsed) throw new AdmissionError('not_found', 'link not found')
    const { engine } = this.deps
    const request = await engine.requestOf(parsed.requestId)
    if (request?.kind !== 'admission') throw new AdmissionError('not_found', 'link not found')
    const steps = await engine.stepsOf(request.id)
    const step = byAction(steps, 'request_documents')
    if (!step) throw new AdmissionError('not_found', 'link not found')
    const output = this.documentsOf(step)
    if (!linkMatches(this.deps.linkSecret, request.id, output.linkVersion, parsed.token)) {
      throw new AdmissionError('not_found', 'link not found')
    }
    const arrived = byAction(steps, 'complete_admission')?.status === 'done'
    if (request.status !== 'running' || !request.personId || arrived)
      throw new AdmissionError('closed', 'admission closed')
    if (linkExpired(output, this.now())) throw new AdmissionError('closed', 'link expired')
    const person = await this.deps.core.getPerson(request.personId)
    if (!person) throw new AdmissionError('closed', 'admission closed')
    return { request, step, output, person }
  }

  documentsLink(request: FlowRequest, steps: FlowStep[]): string | null {
    const step = byAction(steps, 'request_documents')
    if (!step || step.status !== 'waiting' || request.status !== 'running') return null
    const output = this.documentsOf(step)
    if (!output.sentAt || linkExpired(output, this.now())) return null
    return this.linkUrl(request.id, output.linkVersion)
  }

  async checkLink(link: string): Promise<void> {
    await this.openLink(link)
  }

  async linkPage(link: string): Promise<LinkPage> {
    const { step, output, person } = await this.openLink(link)
    return {
      firstName: firstName(person.preferredName ?? person.name),
      open: step.status === 'waiting',
      dueDate: step.dueDate,
      cpfNumber: asksCpf(step.definition.collects)
        ? output.cpf?.number
          ? { tail: output.cpf.tail ?? null }
          : 'missing'
        : null,
      documents: effectiveDocuments(output, step.definition.collects).map((document) => ({
        ...document,
        ...(output.documents[document.key] as DocumentState),
      })),
    }
  }

  async receiveDocument(link: string, key: string, bytes: Buffer): Promise<DocumentState> {
    const { core, engine, gateway, actions } = this.deps
    const { request, step, person } = await this.openLink(link)
    const document = step.definition.collects.find((candidate) => candidate.key === key)
    if (!document) throw new AdmissionError('not_found', 'document not found')
    if (step.status !== 'waiting')
      throw new AdmissionError('invalid_state', 'the documents are with the people team')
    if (bytes.length === 0 || bytes.length > MAX_FILE_BYTES) {
      throw new AdmissionError('invalid_input', 'the file is empty or too large')
    }
    const mediaType = sniffMediaType(bytes)
    if (!mediaType) throw new AdmissionError('invalid_input', 'the file is not a photo or a PDF')
    const check = await runAgentStep(gateway, actions, {
      agent: AGENT,
      action: 'check_document',
      subjectRef: requestRef(request.id),
      recordedInput: { document: key, mediaType, bytes: bytes.length },
      recordedOutput: (result) => ({
        readable: result.readable,
        isRequestedDocument: result.isRequestedDocument,
        nameOnDocument: result.nameOnDocument,
        expired: result.expired,
      }),
      call: {
        feature: 'admission_document_check',
        system: documentCheckSystem,
        prompt: documentCheckPrompt(document, person.name),
        schema: documentCheckSchema,
        files: [{ mediaType, data: bytes.toString('base64') }],
        effort: 'low',
        maxTokens: 2000,
      },
    }).catch(() => null)
    const issue = check ? issueOf(check) : null
    const at = this.now().toISOString()
    let state: DocumentState
    let cpfRead: string | null = null
    let companyRead: CompanyRegistration | null = null
    if (issue) {
      state = { status: 'refused', issue: issueText[issue], at }
    } else {
      const family = document.tier === 'health' ? 'health_document' : 'document'
      await core.writeField(person.id, familyField(family, key), encodeFile(mediaType, bytes))
      if (check && document.tier === 'personal') {
        const numbers: [string, string | null][] = [
          ['cpf', check.numbers.cpf ? validCpf(check.numbers.cpf) : null],
          ['national_id', check.numbers.nationalId ? validNationalId(check.numbers.nationalId) : null],
          ['pis', check.numbers.pis ? validPis(check.numbers.pis) : null],
        ]
        for (const [field, value] of numbers) if (value) await core.writeField(person.id, field, value)
        cpfRead = numbers[0]?.[1] ?? null
        const address = key === ADDRESS_DOCUMENT && check.address ? formatAddress(check.address) : null
        if (address) await core.writeField(person.id, 'address', address)
        companyRead = key === COMPANY_DOCUMENT ? companyRegistration(check.company) : null
      }
      state = { status: check ? 'received' : 'unchecked', issue: null, at }
    }
    let complete = false
    await engine.patchStep(request.id, step.key, (current) => {
      const output = this.documentsOf(current)
      output.documents[key] = state
      if (companyRead) output.company = companyRead
      if (cpfRead) {
        const typed = output.cpf?.number === 'typed'
        output.cpf = {
          number: typed ? 'typed' : 'read',
          shownOnId: (output.cpf?.shownOnId ?? false) || key !== CPF_DOCUMENT,
          tail: typed ? output.cpf?.tail : cpfRead.slice(-2),
        }
      }
      complete = requiredDone(output, current.definition.collects)
      return { output, note: documentsProgress(output, current.definition.collects) }
    })
    if (complete) await engine.wake(request.id, step.key)
    if (state.status !== 'refused') await this.wakeContract(request.id)
    if (document.tier === 'health' && state.status !== 'refused') {
      const exam = byAction(await engine.stepsOf(request.id), 'follow_medical_exam')
      if (exam?.status === 'waiting') await engine.wake(request.id, exam.key)
    }
    return state
  }

  async receiveCpf(link: string, value: string): Promise<void> {
    const { core, engine } = this.deps
    const { request, step, person } = await this.openLink(link)
    if (!asksCpf(step.definition.collects)) throw new AdmissionError('not_found', 'document not found')
    if (step.status !== 'waiting')
      throw new AdmissionError('invalid_state', 'the documents are with the people team')
    const cpf = validCpf(value)
    if (!cpf) throw new AdmissionError('invalid_input', 'the CPF number is not valid')
    await core.writeField(person.id, 'cpf', cpf)
    let complete = false
    await engine.patchStep(request.id, step.key, (current) => {
      const output = this.documentsOf(current)
      output.cpf = { number: 'typed', shownOnId: output.cpf?.shownOnId ?? false, tail: cpf.slice(-2) }
      complete = requiredDone(output, current.definition.collects)
      return { output, note: documentsProgress(output, current.definition.collects) }
    })
    if (complete) await engine.wake(request.id, step.key)
    await this.wakeContract(request.id)
  }

  private async wakeContract(requestId: string) {
    const contract = byAction(await this.deps.engine.stepsOf(requestId), 'send_contract')
    if (contract?.status === 'waiting' && contract.approval && !contract.output)
      await this.deps.engine.wake(requestId, contract.key)
  }

  async startDirect(viewer: Viewer, body: unknown): Promise<{ requestId: string }> {
    this.requireManager(viewer)
    const { directHire, core } = this.deps
    if (!directHire) throw new AdmissionError('invalid_state', 'direct admissions are not available')
    const parsed = directHireSchema.safeParse(body)
    if (!parsed.success)
      throw new AdmissionError(
        'invalid_input',
        'the admission needs a name, e-mail, role, contract and leader',
      )
    const input = parsed.data
    const leader = await core.getPerson(input.leaderId)
    if (!leader || leader.status === 'offboarded')
      throw new AdmissionError('invalid_input', 'the leader is not in the company')
    const team = leader.teamId
      ? (await core.listTeams()).find((item) => item.id === leader.teamId)
      : undefined
    const position = input.positionId
      ? (await selectablePositions(core)).find((item) => item.id === input.positionId)
      : undefined
    if (input.positionId && !position) throw new AdmissionError('invalid_input', 'the role does not exist')
    const seniority = input.seniorityId
      ? (await selectableSeniorities(core)).find((item) => item.id === input.seniorityId)
      : undefined
    if (input.seniorityId && !seniority)
      throw new AdmissionError('invalid_input', 'the seniority does not exist')
    const { applicationId } = await directHire({
      name: input.name,
      email: input.email.toLowerCase(),
      phone: input.phone?.trim() || null,
      title: positionWithSeniority(
        { seniorityName: seniority?.name },
        position ?? { title: input.title, level: null },
      ),
      contract: input.contract,
      positionId: position?.id ?? null,
      seniorityId: seniority?.id ?? null,
      startDate: input.startDate ?? null,
      teamId: team?.id ?? null,
      teamName: team?.name ?? null,
      hiringManagerId: leader.id,
      requestedBy: viewer.personId,
    })
    const request = await this.startFromHire(applicationId, viewer.personId)
    if (!request) throw new AdmissionError('invalid_state', 'the admission could not start')
    return { requestId: request.id }
  }

  private requireManager(viewer: Viewer): void {
    if (!viewer.roles.some((role) => managerRoles.has(role))) {
      throw new AdmissionError('forbidden', 'only the people team runs admissions')
    }
  }

  private async managedRequest(viewer: Viewer, requestId: string) {
    this.requireManager(viewer)
    const request = await this.deps.engine.requestOf(requestId)
    if (request?.kind !== 'admission') throw new AdmissionError('not_found', 'admission not found')
    return { request, steps: await this.deps.engine.stepsOf(request.id) }
  }

  async record(viewer: Viewer, requestId: string) {
    const { steps } = await this.managedRequest(viewer, requestId)
    const step = byAction(steps, 'draft_record')
    const output = step ? parseOutput(recordOutputSchema, step.output) : undefined
    if (!step || !output) throw new AdmissionError('not_found', 'the record is not proposed yet')
    return { status: step.status, editable: step.status === 'awaiting_approval', ...output }
  }

  async editRecord(viewer: Viewer, requestId: string, body: unknown) {
    const { request, steps } = await this.managedRequest(viewer, requestId)
    const step = byAction(steps, 'draft_record')
    if (step?.status !== 'awaiting_approval') {
      throw new AdmissionError('invalid_state', 'the record is not waiting for the approval')
    }
    const parsed = recordPatchSchema.safeParse(body)
    if (!parsed.success) throw new AdmissionError('invalid_input', 'invalid record')
    const { core } = this.deps
    const [people, positions, seniorities, teams] = await Promise.all([
      core.listPeople(),
      selectablePositions(core),
      selectableSeniorities(core),
      core.listTeams(),
    ])
    const patch = parsed.data
    const unknown =
      (patch.teamId && !teams.some((team) => team.id === patch.teamId)) ||
      (patch.positionId && !positions.some((position) => position.id === patch.positionId)) ||
      (patch.seniorityId && !seniorities.some((seniority) => seniority.id === patch.seniorityId)) ||
      (patch.leaderId && !people.some((person) => person.id === patch.leaderId))
    if (unknown) throw new AdmissionError('invalid_input', 'unknown team, position, seniority or leader')
    await this.deps.engine.patchStep(request.id, step.key, (current) => {
      const output = parseOutput(recordOutputSchema, current.output)
      if (!output) return undefined
      const record: AdmissionRecord = {
        ...output.record,
        ...patch,
        workEmail:
          patch.workEmail === undefined
            ? this.followSocialName(output.record, patch.preferredName, people)
            : (patch.workEmail?.toLowerCase() ?? null),
      }
      const missing = missingOf(record)
      return { output: { ...output, record, missing }, note: recordNote(missing) }
    })
    return this.record(viewer, requestId)
  }

  private followSocialName(
    record: AdmissionRecord,
    preferredName: string | null | undefined,
    people: readonly Person[],
  ): string | null {
    const domain = this.deps.emailDomain
    if (
      preferredName === undefined ||
      preferredName === record.preferredName ||
      !domain ||
      !record.workEmail
    ) {
      return record.workEmail
    }
    const taken = new Set(
      people.map((person) => person.workEmail.toLowerCase()).filter((email) => email !== record.workEmail),
    )
    if (workEmailFor(record.name, domain, taken, record.preferredName) !== record.workEmail)
      return record.workEmail
    return workEmailFor(record.name, domain, taken, preferredName)
  }

  async fillGap(viewer: Viewer, requestId: string, body: unknown) {
    const { request, steps } = await this.managedRequest(viewer, requestId)
    const parsed = recordGapSchema.safeParse(body)
    if (!parsed.success) throw new AdmissionError('invalid_input', 'send one leader or one position')
    const { core } = this.deps
    const gap = parsed.data
    if (!request.personId) return this.leaderWithoutPerson(request.id, steps, gap)
    const person = await this.requirePerson(request)
    if ('leaderId' in gap) {
      const leader = await core.getPerson(gap.leaderId)
      if (!leader || leader.id === person.id || (await core.isLeaderOf(person.id, leader.id)))
        throw new AdmissionError('invalid_input', 'unknown leader')
      await core.upsertPerson({ ...person, leaderId: leader.id })
    } else {
      if (!(await selectablePositions(core)).some((position) => position.id === gap.positionId))
        throw new AdmissionError('invalid_input', 'unknown position')
      if (gap.seniorityId && !(await selectableSeniorities(core)).some((item) => item.id === gap.seniorityId))
        throw new AdmissionError('invalid_input', 'unknown seniority')
      await core.upsertPerson({
        ...person,
        positionId: gap.positionId,
        ...(gap.seniorityId ? { seniorityId: gap.seniorityId } : {}),
      })
    }
    const waiting = steps.filter(
      (step) =>
        step.status === 'waiting' &&
        ['brief_leader', 'prepare_access', 'request_accounts', 'draft_signature'].includes(
          step.definition.action ?? '',
        ),
    )
    for (const step of waiting) await this.deps.engine.wake(request.id, step.key)
    return { ok: true }
  }

  private async leaderWithoutPerson(
    requestId: string,
    steps: readonly FlowStep[],
    gap: z.infer<typeof recordGapSchema>,
  ) {
    if (!('leaderId' in gap)) throw new AdmissionError('invalid_input', 'the admission has no person yet')
    if (!(await this.deps.core.getPerson(gap.leaderId)))
      throw new AdmissionError('invalid_input', 'unknown leader')
    const brief = steps.find((step) => step.status === 'waiting' && step.definition.action === 'brief_leader')
    if (!brief) throw new AdmissionError('invalid_input', 'the admission has no notice waiting for a leader')
    await this.deps.engine.patchStep(requestId, brief.key, (step) => ({
      output: { ...((step.output ?? {}) as Record<string, unknown>), leaderId: gap.leaderId },
    }))
    await this.deps.engine.wake(requestId, brief.key)
    return { ok: true }
  }

  async documents(viewer: Viewer, requestId: string): Promise<DocumentRow[]> {
    const { steps } = await this.managedRequest(viewer, requestId)
    const step = byAction(steps, 'request_documents')
    if (!step) throw new AdmissionError('not_found', 'the admission does not collect documents')
    const output = this.documentsOf(step)
    return effectiveDocuments(output, step.definition.collects).map((document) => ({
      ...document,
      ...(output.documents[document.key] as DocumentState),
    }))
  }

  async readDocument(viewer: Viewer, requestId: string, key: string) {
    const { request, steps } = await this.managedRequest(viewer, requestId)
    const document = byAction(steps, 'request_documents')?.definition.collects.find(
      (item) => item.key === key,
    )
    if (!document || !request.personId) throw new AdmissionError('not_found', 'document not found')
    const field = familyField(document.tier === 'health' ? 'health_document' : 'document', key)
    try {
      const value = await this.deps.core.readField(viewer, request.personId, field, 'admission_documents')
      const file = value ? decodeFile(value) : null
      if (!file) throw new AdmissionError('not_found', 'document not received')
      return { name: document.name, ...file }
    } catch (error) {
      if (error instanceof FieldReadDenied) throw new AdmissionError('forbidden', 'not allowed to read it')
      throw error
    }
  }

  async newLink(viewer: Viewer, requestId: string): Promise<{ link: string }> {
    const { request, steps } = await this.managedRequest(viewer, requestId)
    const step = byAction(steps, 'request_documents')
    if (!step) throw new AdmissionError('not_found', 'the admission does not collect documents')
    if (request.status !== 'running') throw new AdmissionError('invalid_state', 'the admission is closed')
    if (step.status !== 'waiting' || !request.personId)
      throw new AdmissionError('invalid_state', 'the admission is not asking for documents')
    let version = 1
    await this.deps.engine.patchStep(request.id, step.key, (current) => {
      const output = this.documentsOf(current)
      version = output.linkVersion + 1
      return { output: { ...output, linkVersion: version, linkIssuedAt: this.now().toISOString() } }
    })
    return { link: this.linkUrl(request.id, version) }
  }

  private async freeSlot(hostId: string, date: string, time: string, minutes: number) {
    const wanted = zonedTime(date, time, this.timeZone)
    const dayEnd = zonedTime(date, '18:00', this.timeZone)
    const busy = await this.deps.calendar.busy(
      [hostId],
      zonedTime(date, '00:00', this.timeZone).toISOString(),
      zonedTime(date, '23:59', this.timeZone).toISOString(),
    )
    const length = minutes * 60 * 1000
    for (
      let start = wanted.getTime();
      start + length <= Math.max(dayEnd.getTime(), wanted.getTime() + length);
      start += 30 * 60 * 1000
    ) {
      const end = start + length
      const clash = busy.some(
        (interval) => Date.parse(interval.start) < end && Date.parse(interval.end) > start,
      )
      if (!clash) {
        return {
          start: new Date(start),
          end: new Date(end),
          movedFrom: start === wanted.getTime() ? null : wanted,
        }
      }
    }
    return { start: wanted, end: new Date(wanted.getTime() + length), movedFrom: null, conflict: true }
  }

  private async meetingHost(
    person: { id: string; leaderId: string | null },
    meeting: { with: string },
    fallback: string | null,
  ): Promise<string | null> {
    if (meeting.with === 'leader') return person.leaderId
    if (meeting.with === 'ceo') return (await this.deps.core.chainAbove(person.id)).at(-1)?.id ?? null
    return fallback
  }

  private async planMeetings(ctx: ActionContext): Promise<ActionResult> {
    const anchor = ctx.request.anchorDate
    if (!anchor) throw new Error('the admission has no start date')
    const person = await this.requirePerson(ctx.request)
    const recordStep = byAction(await this.deps.engine.stepsOf(ctx.request.id), 'draft_record')
    const record = recordStep ? parseOutput(recordOutputSchema, recordStep.output) : undefined
    const lines: string[] = []
    for (const meeting of ctx.step.definition.meetings) {
      const hostId = await this.meetingHost(person, meeting, record?.approvedBy ?? ctx.request.requestedBy)
      if (!hostId) {
        lines.push(`- ${meeting.title}: sem quem receba no organograma`)
        continue
      }
      const slot = await this.freeSlot(hostId, addDays(anchor, meeting.day), meeting.time, meeting.minutes)
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: this.timeZone }).format(slot.start)
      lines.push(
        `- ${dayLabel(day, this.timeZone)}, ${localClock(slot.start, this.timeZone)}: ${meeting.title}`,
      )
    }
    return {
      status: 'done',
      note: `Reuniões prontas para marcar depois da aprovação de Gente:\n${lines.join('\n')}`,
    }
  }

  private async workCalendarReady(personId: string): Promise<boolean | null> {
    if (!this.deps.access) return null
    const { granted } = await this.deps.access.personAccess(personId)
    return granted.some(isGoogle)
  }

  private async scheduleMeetings(ctx: ActionContext): Promise<ActionResult> {
    const { core, engine, calendar } = this.deps
    const anchor = ctx.request.anchorDate
    if (!anchor) throw new Error('the admission has no start date')
    const person = await this.requirePerson(ctx.request)
    const hire = await this.requireHire(ctx.request)
    const recordStep = byAction(await engine.stepsOf(ctx.request.id), 'draft_record')
    const record = recordStep ? parseOutput(recordOutputSchema, recordStep.output) : undefined
    const output = parseOutput(meetingsOutputSchema, ctx.step.output) ?? { meetings: [] }
    const workCalendar = await this.workCalendarReady(person.id)
    if (workCalendar === false) {
      return {
        status: 'waiting',
        note: 'Marca a primeira semana quando a conta do Google da pessoa estiver pronta, para os convites irem à agenda dela.',
        output,
        wakeAt: new Date(ctx.now.getTime() + HOUR),
      }
    }
    const booked = new Set(output.meetings.map((meeting) => meeting.key))
    const notes: string[] = []
    const who = person.preferredName ?? person.name
    for (const meeting of ctx.step.definition.meetings) {
      if (booked.has(meeting.key)) continue
      const hostId = await this.meetingHost(person, meeting, record?.approvedBy ?? ctx.request.requestedBy)
      if (!hostId) {
        notes.push(
          `${meeting.title} ficou sem marcar: ${meeting.with === 'ceo' ? 'a pessoa não tem a presidência acima no organograma' : 'a pessoa não tem liderança no cadastro'}`,
        )
        continue
      }
      try {
        const slot = await this.freeSlot(hostId, addDays(anchor, meeting.day), meeting.time, meeting.minutes)
        const { eventId } = await calendar.createEvent({
          title: `${meeting.title} · ${who}`,
          description: `Primeira semana de ${person.name}.`,
          startsAt: slot.start.toISOString(),
          endsAt: slot.end.toISOString(),
          organizerPersonId: hostId,
          attendeePersonIds: workCalendar ? [hostId, person.id] : [hostId],
          guestEmails: workCalendar || !hire.email ? [] : [hire.email],
        })
        const entry: BookedMeeting = {
          key: meeting.key,
          title: meeting.title,
          startsAt: slot.start.toISOString(),
          endsAt: slot.end.toISOString(),
          hostId,
          eventId,
          movedFrom: slot.movedFrom ? slot.movedFrom.toISOString() : null,
        }
        output.meetings.push(entry)
        const host = await core.getPerson(hostId)
        if (slot.movedFrom) {
          notes.push(
            `${meeting.title} passou para ${localClock(slot.start, this.timeZone)} porque ${host?.preferredName ?? host?.name ?? 'quem recebe'} tinha outra reunião`,
          )
        } else if ('conflict' in slot) {
          notes.push(
            `${meeting.title} ficou em conflito com outra reunião de ${host?.preferredName ?? host?.name ?? 'quem recebe'}`,
          )
        }
      } catch (error) {
        if (ctx.step.attempts >= 6) throw error
        return {
          status: 'waiting',
          note: `${output.meetings.length} de ${ctx.step.definition.meetings.length} reuniões marcadas. A agenda não respondeu; tento de novo em uma hora.`,
          output,
          wakeAt: new Date(ctx.now.getTime() + HOUR),
        }
      }
    }
    const count = output.meetings.length
    return {
      status: 'done',
      note: [`${count} ${count === 1 ? 'reunião marcada' : 'reuniões marcadas'}`, ...notes]
        .join('. ')
        .concat('.'),
      output,
    }
  }

  private async draftWelcome(ctx: ActionContext): Promise<ActionResult> {
    const { body } = await this.welcomeMessage(ctx)
    return { status: 'done', note: `Boas-vindas pronta para Gente aprovar:\n\n${body}` }
  }

  private async sendWelcome(ctx: ActionContext): Promise<ActionResult> {
    const { applicationId, subject, body } = await this.welcomeMessage(ctx)
    const { channel } = await this.deps.hires.message(applicationId, { subject, body })
    return { status: 'done', note: `Boas-vindas mandada por ${channel === 'email' ? 'e-mail' : 'WhatsApp'}.` }
  }

  private async welcomeMessage(ctx: ActionContext) {
    const anchor = ctx.request.anchorDate
    if (!anchor) throw new Error('the admission has no start date')
    const person = await this.requirePerson(ctx.request)
    const hire = await this.requireHire(ctx.request)
    const steps = await this.deps.engine.stepsOf(ctx.request.id)
    const meetingsStep = byAction(steps, 'schedule_meetings')
    const meetings = [
      ...((meetingsStep && parseOutput(meetingsOutputSchema, meetingsStep.output)?.meetings) ?? []),
    ].sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    const firstDay = ctx.definition.documents.find((document) => /primeiro dia/i.test(document.title))
    const lines = meetings.map((meeting) => {
      const at = new Date(meeting.startsAt)
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: this.timeZone }).format(at)
      return `- ${dayLabel(day, this.timeZone)}, ${localClock(at, this.timeZone)}: ${meeting.title}`
    })
    const name = firstName(person.preferredName ?? person.name)
    return {
      applicationId: hire.applicationId,
      subject: 'Seu primeiro dia',
      body: [
        `Oi, ${name}! Está tudo pronto para o seu primeiro dia, ${dayLabel(anchor, this.timeZone)}.`,
        firstDay?.body ?? null,
        lines.length ? `A sua primeira semana:\n${lines.join('\n')}` : null,
        ctx.definition.steps.some((step) => step.action === 'prepare_health_plan')
          ? 'Se quiser incluir dependentes no plano de saúde, responda esta mensagem dizendo quantos. O DP pede os dados depois.'
          : null,
        ctx.definition.steps.some((step) => step.action === 'draft_signature')
          ? 'Responda esta mensagem com uma foto sua, de rosto e com fundo claro. Ela vai para a sua assinatura de e-mail e para o Slack.'
          : null,
        'Se tiver qualquer dúvida, é só responder esta mensagem.',
      ]
        .filter(Boolean)
        .join('\n\n'),
    }
  }

  private async followMedicalExam(ctx: ActionContext): Promise<ActionResult> {
    const steps = await this.deps.engine.stepsOf(ctx.request.id)
    const documents = byAction(steps, 'request_documents')
    const state = documents
      ? parseOutput(documentsOutputSchema, documents.output)?.documents.medical_exam
      : undefined
    if (satisfied(state)) {
      return {
        status: 'done',
        note: 'O ASO chegou pelo link de documentos. O DP confere o resultado e aprova.',
      }
    }
    const by = ctx.request.anchorDate
      ? ` até ${dayLabel(addDays(ctx.request.anchorDate, -3), this.timeZone)}`
      : ''
    return {
      status: 'waiting',
      note: `O DP marca o exame com a clínica${by}. A IA cobra o ASO da pessoa com os outros documentos. Dados a confirmar com DP.`,
      wakeAt: new Date(ctx.now.getTime() + 24 * 60 * 60 * 1000),
    }
  }

  private async draftSignature(ctx: ActionContext): Promise<ActionResult> {
    if (!ctx.request.personId) {
      return {
        status: 'waiting',
        note: 'Espera o cadastro da pessoa. A assinatura sai sozinha quando Gente aprovar o cadastro.',
        wakeAt: new Date(ctx.now.getTime() + HOUR),
      }
    }
    const person = await this.requirePerson(ctx.request)
    const [positions, teams] = await Promise.all([this.deps.core.listPositions(), this.deps.core.listTeams()])
    const position = positions.find((item) => item.id === person.positionId)?.title
    const team = teams.find((item) => item.id === person.teamId)?.name
    const signature = [
      person.preferredName ?? person.name,
      position,
      team ? `Time ${team}` : null,
      person.workEmail,
    ]
      .filter(Boolean)
      .join('\n')
    return {
      status: 'done',
      note: 'Assinatura pronta para Gente aprovar. A foto chega na resposta do e-mail do primeiro dia, e o guia de foto e assinatura está em https://assets.arvore.dev.',
      output: { signature },
    }
  }

  private async followAccounts(ctx: ActionContext): Promise<ActionResult> {
    const wait = (note: string, output: Record<string, unknown> = {}): ActionResult => ({
      status: 'waiting',
      note,
      output,
      wakeAt: new Date(ctx.now.getTime() + HOUR),
    })
    if (!ctx.request.personId) return wait('Abre quando Gente aprovar o cadastro.')
    const steps = await this.deps.engine.stepsOf(ctx.request.id)
    const contract = byAction(steps, 'send_contract') ?? steps.find((step) => step.key === 'contract')
    if (contract && !['done', 'skipped'].includes(contract.status)) {
      return wait('Abre quando o contrato for assinado.')
    }
    const person = await this.requirePerson(ctx.request)
    if (!person.positionId) {
      return wait('Falta o cargo no cadastro. Escolha aqui, e as contas do pacote do cargo abrem sozinhas.', {
        missing: 'position',
      })
    }
    const access = this.deps.access as AccessState
    await access.openTasks?.(person.id)
    await access.runGrants?.(person.id)
    const [state, tasks] = await Promise.all([
      access.personAccess(person.id),
      access.openTasksFor?.(person.id),
    ])
    const grantsOpen = tasks ? tasks.some((task) => task.action === 'grant') : state.pending.length > 0
    const pending = grantsOpen ? [...state.pending].sort(googleFirst) : []
    const granted = [...state.granted].sort(googleFirst)
    const systems = [
      ...pending.map((item) => ({
        systemId: item.systemId,
        name: item.name,
        status: 'pending' as const,
        state: item.state ?? 'open',
        error: item.error ?? null,
      })),
      ...granted.map((item) => ({ systemId: item.systemId, name: item.name, status: 'done' as const })),
    ].sort(googleFirst)
    const output = { workEmail: person.workEmail, systems }
    const email = `E-mail de trabalho: ${person.workEmail}.`
    const ready = granted.length ? `Prontas: ${listPt(granted.map((item) => item.name))}.` : null
    if (!grantsOpen) {
      return {
        status: 'done',
        note: ready ? `${email} ${ready}` : `${email} O pacote do cargo não pede contas.`,
        output,
      }
    }
    const names = (items: readonly PendingAccess[]) => listPt(items.map((item) => item.name))
    const signUp = new Set(access.signUpSystems ?? [])
    const idle = pending.filter((item) => !item.state || item.state === 'open' || item.state === 'done')
    const signingUp = idle.filter((item) => signUp.has(item.systemId))
    const waiting = idle.filter((item) => !signUp.has(item.systemId))
    const running = pending.filter((item) => item.state === 'running')
    const failed = pending.filter((item) => item.state === 'error')
    return wait(
      [
        email,
        failed.length
          ? `Com erro: ${failed.map((item) => `${item.name} (${item.error ?? 'falhou sem motivo'})`).join('; ')}.`
          : null,
        running.length ? `Criando agora: ${names(running)}.` : null,
        signingUp.length
          ? `Esperando a pessoa criar a conta pelo link do e-mail de boas-vindas: ${names(signingUp)}.`
          : null,
        waiting.length ? `Esperando Gente aprovar em Acessos: ${names(waiting)}.` : null,
        ready,
      ]
        .filter(Boolean)
        .join(' '),
      output,
    )
  }

  private async followAccess(ctx: ActionContext): Promise<ActionResult> {
    const person = await this.requirePerson(ctx.request)
    if (!person.positionId) {
      return {
        status: 'waiting',
        note: 'Falta o cargo no cadastro. Escolha aqui, e os acessos do pacote do cargo abrem sozinhos.',
        output: { missing: 'position' },
        wakeAt: new Date(ctx.now.getTime() + HOUR),
      }
    }
    if (this.deps.access) {
      const state = await this.deps.access.personAccess(person.id)
      const granted = state.granted.map((item) => item.name)
      if (state.pending.length === 0 && granted.length) {
        return { status: 'done', note: `Prontos: ${listPt(granted)}.`, output: { granted } }
      }
      return {
        status: 'waiting',
        note: [
          granted.length ? `Prontos: ${listPt(granted)}` : null,
          `Faltam: ${listPt(state.pending.map((item) => item.name))}`,
        ]
          .filter(Boolean)
          .join('. ')
          .concat('.'),
        output: { granted },
        wakeAt: new Date(ctx.now.getTime() + HOUR),
      }
    }
    const events = await this.deps.core.listEvents({ personId: person.id, roles: [] }, person.id)
    const granted = events.filter((event) => event.type === 'access_granted').map((event) => event.summary)
    const output = accessOutputSchema.parse({ granted })
    const due = ctx.step.dueDate
    if (due && ctx.today >= due) {
      return {
        status: 'done',
        note: granted.length
          ? `${granted.length} ${granted.length === 1 ? 'acesso liberado' : 'acessos liberados'}.`
          : 'Nenhum acesso liberado até a véspera: confira em Acessos.',
        output,
      }
    }
    return {
      status: 'waiting',
      note: granted.length
        ? `${granted.length} ${granted.length === 1 ? 'acesso liberado' : 'acessos liberados'} até agora.`
        : 'Pedidos abertos em Acessos para o pacote do cargo.',
      output,
      wakeAt: due ? zonedTime(due, '07:00', this.timeZone) : new Date(ctx.now.getTime() + DAY),
    }
  }

  private async complete(ctx: ActionContext): Promise<ActionResult> {
    const { core } = this.deps
    const person = await this.requirePerson(ctx.request)
    if (person.status === 'candidate_hired') await core.upsertPerson({ ...person, status: 'onboarding' })
    await core.appendEvent({
      id: completionEventId(ctx.request.id),
      personId: person.id,
      type: 'admission_completed',
      occurredAt: ctx.now.toISOString(),
      source: 'admission',
      tier: 'general',
      summary: 'Admissão concluída',
      ref: requestRef(ctx.request.id),
    })
    return { status: 'done', note: 'Pessoa em integração.' }
  }
}
