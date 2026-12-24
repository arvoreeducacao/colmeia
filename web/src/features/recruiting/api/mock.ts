import { ApiError } from '../../../api/fetch-json.js'
import { fixtureSession } from '../../../session/fixture-session.js'
import { noBrowser } from '../live-browser.js'
import {
  ChallengeImportError,
  type DraftField,
  type DraftListener,
  type DraftPiece,
  draftFields,
  type IntakeAnswer,
  type RecruitingClient,
} from './client.js'
import {
  buildExampleActivity,
  buildExamplePrepKit,
  buildExamplePrepReport,
  exampleRecording,
  unclassified,
} from './example-coding.js'
import {
  buildExampleData,
  type ExampleData,
  exampleAdmission,
  exampleInterviewId,
  exampleLeaders,
  examplePeople,
  exampleProspects,
  exampleStandardApproval,
} from './example-data.js'
import { exampleInsiders, exampleInternalMatches, exampleTalentPool } from './example-internal.js'
import { type ExampleLiveSession, exampleBroughtSetup } from './example-live.js'
import {
  buildExampleCallBoard,
  buildExampleCallExercises,
  buildExampleCallPlans,
  exampleSalesCallIds,
  exampleTrialExercise,
} from './example-sales-call.js'
import {
  type Application,
  type ApprovalDelivery,
  type CandidateAnswers,
  type Challenge,
  type CodingAttempt,
  type CodingRemark,
  type ConversationHold,
  challengeInputSchema,
  challengeZipBytes,
  codingReviewInputSchema,
  type GuidanceEntry,
  guidanceMaxLength,
  type Insider,
  type IntakeQuestion,
  type InternalMatches,
  type LeaderReading,
  type LinkedInConnection,
  type Mailbox,
  maxExtraMinutes,
  maxPlannedChallenges,
  type NewTrial,
  type OpeningDetail,
  type OpeningDraft,
  type OpeningRequest,
  type OpeningRow,
  type OpeningSetup,
  type OpeningSources,
  type OpeningText,
  type OpeningTextDetail,
  openingRequestMaxLength,
  openingRequestMinLength,
  type PersonRef,
  type Prospect,
  planMinutes,
  prepKitSchema,
  type RequestedOpening,
  type Scenario,
  scenarioInputSchema,
  type TrialKind,
  type VerdictRow,
  type WritingAssessment,
  writingAssessmentInputSchema,
} from './schemas.js'

const clone = <T>(value: T): T => structuredClone(value)

export const mockCheckMs = 6_000

export function meanReviewScore(
  reviews: readonly { criteria: readonly { score: number }[] }[],
): number | null {
  const averages = reviews
    .filter((review) => review.criteria.length > 0)
    .map((review) => review.criteria.reduce((sum, item) => sum + item.score, 0) / review.criteria.length)
  if (averages.length === 0) return null
  return Math.round((averages.reduce((sum, value) => sum + value, 0) / averages.length) * 10) / 10
}

const audioRate = 8000

export function silentWav(seconds: number): Blob {
  const samples = Math.max(1, Math.round(seconds * audioRate))
  const header = new DataView(new ArrayBuffer(44))
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) header.setUint8(offset + i, value.charCodeAt(i))
  }
  text(0, 'RIFF')
  header.setUint32(4, 36 + samples, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  header.setUint32(16, 16, true)
  header.setUint16(20, 1, true)
  header.setUint16(22, 1, true)
  header.setUint32(24, audioRate, true)
  header.setUint32(28, audioRate, true)
  header.setUint16(32, 1, true)
  header.setUint16(34, 8, true)
  text(36, 'data')
  header.setUint32(40, samples, true)
  return new Blob([header.buffer, new Uint8Array(samples).fill(128)], { type: 'audio/wav' })
}

function detailFromRow(row: OpeningRow, openedAt: string): OpeningDetail {
  return {
    id: row.id,
    title: row.title,
    team: row.team,
    status: 'open',
    manager: row.manager,
    pay: null,
    openedAt,
    publicSlug: null,
    goal: {
      target: row.goal.target,
      reached: row.goal.reached,
      stageName: row.goal.stageName,
      dueDate: row.dueDate,
      owner: row.manager,
      candidates: [],
    },
    stages: row.funnel.map((step, index) => ({
      id: step.stageId,
      name: step.name,
      count: step.count,
      actor:
        index === row.funnel.length - 1
          ? { type: 'person' as const, person: row.manager }
          : { type: 'agent' as const, action: index === 0 ? ('screen' as const) : ('grade' as const) },
      now: { highlight: null, detail: null, active: 0 },
      passRule:
        index === row.funnel.length - 1 ? `${row.manager.name.split(' ')[0]} decide` : 'nota 7 ou mais',
    })),
    exits: { total: 0, withFeedback: 0, feedbackWaiting: 0 },
    decisions: [],
    activity: [],
    requests: [],
  }
}

const passRuleLabel = 'para passar'

const trialStages: Record<TrialKind, Pick<OpeningSetup['stages'][number], 'name' | 'uses'>> = {
  sales_call: {
    name: 'Ligação simulada',
    uses: [{ kind: 'call', label: 'Ligação com cliente simulado por IA' }],
  },
  coding: {
    name: 'Entrevista de código',
    uses: [{ kind: 'assessment', label: 'Problema de código com agentes de IA' }],
  },
}

const scoreRule = (score: number) => `nota ${score} ou mais`

function trialStage(trial: NewTrial): OpeningSetup['stages'][number] {
  const rule = scoreRule(trial.minScore)
  const options = [...new Set([5, 6, 7, 8, 9, trial.minScore])].sort((a, b) => a - b).map(scoreRule)
  return {
    id: trial.kind,
    ...trialStages[trial.kind],
    detail: null,
    actor: { type: 'agent', action: 'screen' },
    passRule: { current: rule, options },
  }
}

function setupFromDetail(detail: OpeningDetail): OpeningSetup {
  return {
    openingId: detail.id,
    title: detail.title,
    template: null,
    draftChanges: null,
    feedbackChannel: 'email',
    listed: true,
    messageApproval: { now: exampleStandardApproval, standard: exampleStandardApproval },
    questions: [],
    writingAssessmentId: null,
    stages: detail.stages.map((stage) => ({
      id: stage.id,
      name: stage.name,
      detail: null,
      actor: stage.actor,
      uses: [],
      passRule: { current: stage.passRule, options: [stage.passRule] },
    })),
    approvals: [],
    profile: { skills: [], pay: detail.pay, workplace: { mode: 'hybrid', city: null, days: null } },
    test: null,
    changes: [],
  }
}

export const mockMailboxKey = 'colmeia.mockMailbox'
const mockMailboxEmail = 'marta.quintela@example.com'

type MailboxStore = { get: () => string | null; set: (value: string | null) => void }

function sessionMailboxStore(): MailboxStore {
  let own: string | null = null
  const storage = typeof sessionStorage === 'undefined' ? null : sessionStorage
  return {
    get: () => (storage ? storage.getItem(mockMailboxKey) : own),
    set: (value) => {
      if (!storage) own = value
      else if (value === null) storage.removeItem(mockMailboxKey)
      else storage.setItem(mockMailboxKey, value)
    },
  }
}

export const exampleRequestedOpening: {
  title: string
  team: string
  questions: IntakeQuestion[]
  draft: OpeningDraft
  stages: RequestedOpening['stages']
} = {
  title: 'SDR Júnior',
  team: 'Vendas Nordeste',
  questions: [
    {
      id: 'workplace',
      question: 'A pessoa trabalha de onde?',
      options: ['Remoto', 'Híbrido em Recife', 'Presencial em Recife'],
      field: 'Onde trabalha',
      suggestion: { option: 0, reason: 'as vagas de SDR do ano são remotas' },
    },
    {
      id: 'english',
      question: 'A vaga pede inglês?',
      options: ['Não pede', 'Conversa básica', 'Fluente'],
      field: 'Inglês',
      suggestion: { option: 0, reason: 'o time só atende escolas no Brasil' },
    },
  ],
  draft: {
    title: 'SDR Júnior',
    teamName: 'Vendas Nordeste',
    headcount: 1,
    workplace: { mode: 'remote', city: null, onsiteDays: null },
    contract: 'clt',
    pay: { currency: 'BRL', min: 3900, max: 4700, commission: true },
    summary:
      'Você vai conversar com escolas do Nordeste por telefone e WhatsApp, entender o momento de cada uma e marcar a primeira reunião com quem vende. Não precisa ter trabalhado com educação. Precisa gostar de conversar e de bater meta.',
  },
  stages: [
    { key: 'screening', name: 'Triagem', owner: 'agent' },
    { key: 'assessment', name: 'Prova de IA', owner: 'agent' },
    { key: 'conversation', name: 'WhatsApp', owner: 'agent' },
    { key: 'people_interview', name: 'Dinâmica', owner: 'people_team' },
    { key: 'leader_interview', name: 'Conversa com líder', owner: 'leader' },
    { key: 'offer', name: 'Proposta', owner: 'people_team' },
  ],
}

const exampleApprovalId = '00000000-0000-4000-8000-000000000772'

const exampleSources: OpeningSources = {
  total: 412,
  sources: [
    { source: 'linkedin', count: 214 },
    { source: 'careers_page', count: 121 },
    { source: 'indeed', count: 58 },
    { source: 'referral', count: 19 },
  ],
}

const exampleTexts: Record<'open' | 'waiting', NonNullable<OpeningTextDetail['draft']>> = {
  open: {
    title: 'SDR Júnior',
    teamName: 'Novos Negócios',
    workplace: { mode: 'hybrid', city: 'São Paulo', onsiteDays: 2 },
    contract: 'clt',
    pay: { currency: 'BRL', min: 2000, max: null, commission: true },
    summary:
      'Você abre a conversa com escolas que ainda não conhecem a gente. Liga, escreve, entende o momento de cada uma e marca a primeira reunião com quem vende.\n\nNão precisa ter trabalhado com educação. Precisa gostar de conversar e ter paciência para ouvir um não.',
    responsibilities: [
      'Ligar e escrever para escolas todos os dias, com uma lista que a IA prepara',
      'Entender o que a escola precisa antes de falar do produto',
      'Marcar reuniões para o time de vendas e contar a ele o que ouviu',
      'Anotar cada conversa no CRM no mesmo dia',
    ],
    requirements: [
      'Escrever bem e falar com clareza ao telefone',
      'Organizar a própria semana sem alguém lembrar',
      'Morar em São Paulo ou perto, para dois dias por semana no escritório',
    ],
  },
  waiting: {
    title: 'Analista de Dados',
    teamName: 'Tecnologia',
    workplace: { mode: 'remote', city: null, onsiteDays: null },
    contract: 'clt',
    pay: { currency: 'BRL', min: 6000, max: 8000, commission: false },
    summary:
      'Você transforma dados de uso em resposta para quem decide o produto. Trabalha com as pessoas de produto e de atendimento, e escolhe com elas o que vale medir.',
    responsibilities: [
      'Responder perguntas do time com consultas e gráficos simples de ler',
      'Cuidar da qualidade das tabelas que todo mundo usa',
      'Mostrar o que mudou no uso a cada semana',
    ],
    requirements: ['Escrever SQL sem ajuda', 'Explicar um número para quem não é da área'],
  },
}

const exampleRequestAnswer =
  'Nos dados de exemplo, a IA não responde de verdade. Com a vaga ligada, a resposta aparece aqui.'

export type MockRecruitingClient = RecruitingClient & {
  openingRequests: string[]
  requests: { openingId: string; text: string }[]
  applicationRequests: { applicationId: string; text: string }[]
  decisions: { decisionId: string; optionId: string }[]
}

export const exampleSlackChannels = [
  { id: 'C0EXEMPLO1', name: 'contratacao' },
  { id: 'C0EXEMPLO2', name: 'gente' },
  { id: 'C0EXEMPLO3', name: 'gente-e-dp' },
]

export function createMockRecruitingClient(
  options: {
    now?: () => Date
    data?: ExampleData
    holder?: PersonRef
    mailbox?: MailboxStore
    thinkingMs?: number
  } = {},
): MockRecruitingClient {
  const thinking = options.thinkingMs ?? 0
  const wait = (share: number) =>
    thinking > 0 ? new Promise((resolve) => setTimeout(resolve, thinking * share)) : Promise.resolve()
  const think = () => wait(1)
  const writeDraft = async (draft: OpeningDraft, fields: readonly DraftField[], onDraft?: DraftListener) => {
    for (const field of fields) {
      await wait(0.12)
      onDraft?.({ field, value: draft[field] } as DraftPiece)
    }
  }
  const mailboxStore = options.mailbox ?? sessionMailboxStore()
  const linkedIn: LinkedInConnection = { available: true, status: null, connectedAt: null }
  const now = options.now ?? (() => new Date())
  const data = clone(options.data ?? buildExampleData(now()))
  let approvalDelivery: ApprovalDelivery = { mode: 'direct', channel: null }
  let standardApproval: MessageApproval = clone(exampleStandardApproval)
  const waitingFeedback = (applicationId: string, action: string) => {
    const found = Object.values(data.waitingFeedback)
      .flat()
      .find((item) => item.id === applicationId)
    if (!found) throw new ApiError(409, `/applications/${applicationId}/feedback/${action}`)
    return found
  }
  const waitingReply = (applicationId: string, draftId: string, action: string) => {
    const found = application(applicationId)
    if (found.waitingReply?.id !== draftId) {
      throw new ApiError(409, `/applications/${applicationId}/reply/${action}`)
    }
    return found
  }
  const openingRequests: MockRecruitingClient['openingRequests'] = []
  const requests: MockRecruitingClient['requests'] = []
  const applicationRequests: MockRecruitingClient['applicationRequests'] = []
  const decisions: MockRecruitingClient['decisions'] = []
  const allRows = [...data.rows, ...data.draftRows]
  const callPlans = buildExampleCallPlans()
  const callExercises = buildExampleCallExercises()
  const audioUrls = new Map<string, string>()

  const opening = (openingId: string): OpeningDetail => {
    const existing = data.openings.find((o) => o.id === openingId)
    if (existing) return existing
    const row = allRows.find((r) => r.id === openingId)
    if (!row) throw new ApiError(404, `/openings/${openingId}`)
    const detail = detailFromRow(row, new Date(now().getTime() - 7 * 86_400_000).toISOString())
    if (data.draftRows.includes(row)) {
      const { summary, workplace, contract } = exampleTexts.waiting
      detail.status = 'draft'
      detail.decisions = [
        {
          id: exampleApprovalId,
          title: `Abrir a vaga ${row.title}`,
          detail: null,
          people: [],
          options: [{ id: 'approve', label: 'Abrir a vaga', primary: true }],
          preview: null,
          brief: { summary, workplace, contract, listed: true },
        },
      ]
    }
    data.openings.push(detail)
    return detail
  }

  const texts = new Map<string, OpeningTextDetail>()
  const openingText = (openingId: string): OpeningTextDetail => {
    const existing = texts.get(openingId)
    if (existing) return existing
    const detail = opening(openingId)
    const waiting = detail.status === 'draft'
    const created: OpeningTextDetail = {
      id: openingId,
      title: detail.title,
      status: waiting ? 'awaiting_approval' : 'open',
      slug: detail.publicSlug,
      draft: {
        ...clone(waiting ? exampleTexts.waiting : exampleTexts.open),
        title: detail.title,
        teamName: detail.team,
      },
    }
    texts.set(openingId, created)
    return created
  }

  const setup = (openingId: string): OpeningSetup => {
    const existing = data.setups.find((s) => s.openingId === openingId)
    if (existing) return existing
    const created = setupFromDetail(opening(openingId))
    data.setups.push(created)
    return created
  }

  const prospects = new Map<string, Prospect[]>()
  const internal = new Map<string, InternalMatches>()
  const pool = exampleTalentPool(now())
  const internalOf = (openingId: string) => {
    opening(openingId)
    const existing = internal.get(openingId)
    if (existing) return existing
    const created = exampleInternalMatches(now())
    internal.set(openingId, created)
    return created
  }
  const internalMatch = (matchId: string) => {
    for (const list of internal.values()) {
      const found = list.matches.find((item) => item.id === matchId)
      if (found) return { list, found }
    }
    throw new ApiError(404, `/internal-matches/${matchId}`)
  }
  const visibleMatches = (list: InternalMatches): InternalMatches =>
    clone({ ...list, matches: list.matches.filter((item) => item.status !== 'dismissed') })
  const outreachDecisionIds = new Map<string, string>()
  const prospectsOf = (openingId: string) => {
    const list = prospects.get(openingId) ?? []
    prospects.set(openingId, list)
    return list
  }
  const prospect = (prospectId: string) => {
    for (const list of prospects.values()) {
      const found = list.find((item) => item.id === prospectId)
      if (found) return found
    }
    throw new ApiError(404, `/prospects/${prospectId}`)
  }
  const refreshOutreach = (openingId: string) => {
    const detail = opening(openingId)
    const decisionId = outreachDecisionIds.get(openingId) ?? crypto.randomUUID()
    outreachDecisionIds.set(openingId, decisionId)
    const waiting = prospectsOf(openingId).filter((item) => item.status === 'found' && item.email)
    const first = waiting.find((item) => item.hasEmail) ?? waiting[0]
    const all = prospectsOf(openingId)
    const activityId = `${decisionId.slice(0, -4)}a0a0`
    const found = all.length === 1 ? 'Achou 1 pessoa' : `Achou ${all.length} pessoas`
    const summary =
      waiting.length === 0
        ? `${found} com o perfil da vaga`
        : waiting.length === all.length
          ? `${found} · ${all.length === 1 ? 'espera' : 'esperam'} seu ok`
          : `${found} · ${waiting.length} ${waiting.length === 1 ? 'espera' : 'esperam'} seu ok`
    const previous = detail.activity.find((item) => item.id === activityId)
    detail.activity = [
      {
        id: activityId,
        kind: 'search',
        summary,
        at: previous?.at ?? now().toISOString(),
        undoable: false,
        applicationId: null,
        clipped: false,
      },
      ...detail.activity.filter((item) => item.id !== activityId),
    ]
    const others = detail.decisions.filter((decision) => decision.id !== decisionId)
    if (!first?.email) {
      detail.decisions = others
      return
    }
    const count = waiting.length
    detail.decisions = [
      {
        id: decisionId,
        title: count === 1 ? 'Abordar 1 pessoa que a IA achou' : `Abordar ${count} pessoas que a IA achou`,
        detail: waiting.some((item) => !item.hasEmail)
          ? 'Elas não se inscreveram. A IA escreveu a mensagem de cada uma. Quem tem e-mail recebe do Gmail de quem abriu a vaga; quem não tem, você aborda pelo perfil com a mensagem pronta.'
          : 'Elas não se inscreveram. A IA escreveu um e-mail para cada uma, com onde achou o contato e o link para não receber mais. Sai do Gmail de quem abriu a vaga.',
        people: waiting.map((item) => ({ name: item.name })),
        preview: {
          to: first.name,
          body: `${first.email.subject}\n\n${first.email.body}`,
          more: count - 1,
          channel: 'email',
          kind: 'outreach',
        },
        options: [
          {
            id: 'send',
            label: 'Revisar e mandar',
            primary: true,
          },
        ],
      },
      ...others,
    ]
  }

  const draft = (openingId: string): OpeningSetup => {
    const found = setup(openingId)
    if (!found.draftChanges) throw new ApiError(409, `/openings/${openingId}/setup`)
    return found
  }

  const insiders: Record<string, Insider> = exampleInsiders(now())

  const application = (applicationId: string): Application => {
    const found = data.applications.find((a) => a.id === applicationId)
    if (!found) throw new ApiError(404, `/applications/${applicationId}`)
    return found
  }

  const guidanceEntry = (body: string): GuidanceEntry => {
    const trimmed = body.trim()
    if (trimmed.length > guidanceMaxLength) throw new ApiError(400, '/guidance')
    return trimmed
      ? { body: trimmed, updatedBy: examplePeople.recruiter, updatedAt: now().toISOString() }
      : null
  }

  const savedAnswers: Record<string, CandidateAnswers['answers']> = {}
  const answersOf = (openingId: string) => {
    const key = opening(openingId).id
    savedAnswers[key] ??= []
    return savedAnswers[key]
  }

  const openingGuidance = (openingId: string) => ({
    company: data.guidance.company,
    opening: data.guidance.openings[opening(openingId).id] ?? null,
  })

  const doneAttempt = (sessionId: string, path: string): CodingAttempt => {
    const found = Object.values(data.codingAttempts)
      .flat()
      .find((attempt) => attempt.id === sessionId)
    if (!found) throw new ApiError(404, path)
    if (found.status !== 'done') throw new ApiError(409, path)
    return found
  }

  const holder = options.holder ?? { id: fixtureSession.person.id, name: fixtureSession.person.name }
  const holds = new Map<string, ConversationHold>()

  const holdOf = (applicationId: string): ConversationHold =>
    holds.get(application(applicationId).id) ?? { id: applicationId, takenOverBy: null, takenOverAt: null }

  const hold = (applicationId: string, by: PersonRef | null): ConversationHold => {
    if (by) application(applicationId).waitingReply = null
    const next = {
      id: application(applicationId).id,
      takenOverBy: by?.id ?? null,
      takenOverAt: by ? now().toISOString() : null,
    }
    holds.set(next.id, next)
    return clone(next)
  }

  let prepKit = buildExamplePrepKit()
  const checkStarts = new Map<string, number>()
  const settleChecks = () => {
    for (const challenge of data.challenges) {
      const started = checkStarts.get(challenge.id)
      if (challenge.status !== 'checking' || started === undefined) continue
      if (now().getTime() - started < mockCheckMs) continue
      checkStarts.delete(challenge.id)
      challenge.status = 'draft'
      challenge.checkReport = {
        checkedAt: now().toISOString(),
        items: [
          { key: 'reference_passes', ok: true, detail: 'O gabarito passou nos testes escondidos.' },
          { key: 'starter_fails', ok: true, detail: 'O projeto inicial falhou nos testes, como esperado.' },
          { key: 'no_secrets', ok: true, detail: 'Nenhuma chave ou senha nos arquivos.' },
        ],
      }
    }
  }

  const liveSession = (sessionId: string) => {
    const found = data.liveSessions.find((session) => session.attempt.id === sessionId)
    if (!found) throw new ApiError(404, `/coding/sessions/${sessionId}`)
    return found
  }

  const openLive = (sessionId: string) => {
    const found = liveSession(sessionId)
    if (found.attempt.status !== 'starting' && found.attempt.status !== 'running')
      throw new ApiError(409, `/coding/sessions/${sessionId}`)
    return found
  }

  const runningLive = (sessionId: string, part: string) => {
    const found = liveSession(sessionId)
    if (found.attempt.status !== 'running') throw new ApiError(409, `/coding/sessions/${sessionId}/${part}`)
    return found
  }

  const logLive = (
    session: ExampleLiveSession,
    kind: 'extend' | 'cut_ai' | 'end' | 'browser_release',
    extra = {},
  ) => {
    session.events.push({
      id: crypto.randomUUID(),
      kind,
      actorId: holder.id,
      data: extra,
      createdAt: now().toISOString(),
    })
  }

  const remarkLive = (sessionId: string, kind: CodingRemark['kind'], text: string, atSeconds?: number) => {
    const session = liveSession(sessionId)
    if (session.attempt.status !== 'running') throw new ApiError(409, `/coding/sessions/${sessionId}/${kind}`)
    const elapsed = Math.floor((now().getTime() - Date.parse(session.attempt.startedAt)) / 1000)
    session.remarks.push({
      id: crypto.randomUUID(),
      kind,
      authorId: holder.id,
      authorName: holder.name,
      atSeconds: Math.min(atSeconds ?? elapsed, elapsed),
      text,
      createdAt: now().toISOString(),
    })
  }

  const closeApplication = (applicationId: string, outcome: 'done' | 'failed') => {
    const found = application(applicationId)
    found.steps = found.steps.map((step) => (step.status === 'current' ? { ...step, status: outcome } : step))
    found.allowedActions = []
  }

  const intakes = new Map<string, RequestedOpening>()

  const requestOpening = (text: string): RequestedOpening => {
    const request = text.trim()
    if (request.length < openingRequestMinLength || request.length > openingRequestMaxLength) {
      throw new ApiError(400, '/requests')
    }
    openingRequests.push(request)
    const { title, team, questions, stages } = exampleRequestedOpening
    const id = crypto.randomUUID()
    const row: OpeningRow = {
      id,
      title,
      team,
      headcount: 1,
      badge: null,
      manager: holder,
      peoplePartner: null,
      sourcing: 'inbound',
      funnel: [{ stageId: 'screening', name: 'Triagem', count: 0 }],
      goal: { target: 1, reached: 0, stageName: 'Conversa com líder' },
      dueDate: null,
      now: { kind: 'waiting_on_you', summary: '2 perguntas da IA esperam resposta' },
    }
    data.draftRows.unshift(row)
    data.openings.push({
      ...detailFromRow(row, now().toISOString()),
      status: 'draft',
      decisions: questions.map((question) => ({
        id: `intake-${id}-${question.id}`,
        title: question.question,
        detail: null,
        people: [],
        preview: null,
        options: question.options.map((label, index) => ({
          id: String(index),
          label,
          primary: index === (question.suggestion?.option ?? 0),
        })),
      })),
    })
    const requested: RequestedOpening = {
      id,
      title,
      status: 'intake',
      teamName: team,
      headcount: 1,
      hiringManager: { id: holder.id, name: holder.name },
      requestedBy: { id: holder.id, name: holder.name },
      questions: clone(questions),
      answers: [],
      draft: null,
      stages: clone(stages),
    }
    intakes.set(id, requested)
    return clone(requested)
  }

  const answerIntake = (openingId: string, answers: IntakeAnswer[]): RequestedOpening => {
    const path = `/openings/${openingId}/answers`
    const found = intakes.get(openingId)
    if (!found) throw new ApiError(404, path)
    if (found.status !== 'intake') throw new ApiError(409, path)
    const known = new Set(found.questions.map((question) => question.id))
    if (
      answers.length === 0 ||
      answers.some((answer) => !known.has(answer.questionId) || !answer.answer.trim())
    ) {
      throw new ApiError(400, path)
    }
    const merged = new Map(found.answers.map((answer) => [answer.questionId, answer]))
    for (const answer of answers) merged.set(answer.questionId, { ...answer, answer: answer.answer.trim() })
    found.answers = [...merged.values()]
    const detail = opening(openingId)
    detail.decisions = detail.decisions.filter(
      (decision) => !answers.some((answer) => decision.id === `intake-${openingId}-${answer.questionId}`),
    )
    if (found.answers.length === known.size) {
      found.status = 'awaiting_approval'
      found.draft = clone(exampleRequestedOpening.draft)
    }
    return clone(found)
  }

  const openedOf = (openingId: string) =>
    data.openings.find((item) => item.id === openingId)?.openedAt ?? now().toISOString()

  const stagesOf = (openingId: string) => {
    const detail = data.openings.find((item) => item.id === openingId)
    if (!detail) return []
    return detail.stages.map((stage) => ({
      key: stage.id,
      name: stage.name,
      owner:
        stage.actor.type === 'agent'
          ? ('agent' as const)
          : stage.actor.person.id === detail.manager.id
            ? ('leader' as const)
            : ('people_team' as const),
      count: stage.now.active,
    }))
  }

  const exampleReadings = (): LeaderReading[] =>
    data.applications.flatMap((item) => {
      const decision = item.stageDecision
      const interview = (item.evidence.interviews ?? []).findLast((each) => each.verdict)
      if (!decision || !interview?.verdict) return []
      return [
        {
          openingId: item.opening.id,
          openingTitle: item.opening.title,
          applicationId: item.id,
          name: item.candidate.name,
          stage: interview.stage,
          next: decision.next,
          nextIsYou: true,
          decider: 'people_team' as const,
          suggestion: interview.verdict.suggestion,
          reason: interview.verdict.reason,
          at: decision.at,
          startsAt: interview.startsAt,
          durationSeconds: interview.durationSeconds,
          summary: interview.summary,
          met: interview.criteria.filter((row) => row.evidence === 'shown').length,
          total: interview.criteria.length,
        },
      ]
    })

  const exampleVerdicts = (openingId: string): VerdictRow[] =>
    exampleReadings()
      .filter((reading) => reading.openingId === openingId)
      .flatMap((reading) => {
        const decision = data.applications.find((item) => item.id === reading.applicationId)?.stageDecision
        if (!decision) return []
        return [
          {
            id: decision.id,
            applicationId: reading.applicationId,
            name: reading.name,
            stage: reading.stage,
            next: reading.next,
            nextLeader: decision.nextLeader,
            suggestion: reading.suggestion,
            reason: reading.reason,
            at: reading.at,
            startsAt: reading.startsAt,
            durationSeconds: reading.durationSeconds,
            met: reading.met,
            total: reading.total,
          },
        ]
      })

  return {
    openingRequests,
    requests,
    applicationRequests,
    decisions,
    async listOpenings(status) {
      const rows = status === 'open' ? data.rows : status === 'draft' ? data.draftRows : []
      const openings = rows.map((row) => ({
        ...row,
        verdicts: row.verdicts?.length ? row.verdicts : exampleVerdicts(row.id),
      }))
      return clone({
        counts: { open: data.rows.length, draft: data.draftRows.length, closed: data.closedCount },
        metrics: data.metrics,
        openings,
      })
    },
    async requestOpening(text, onDraft) {
      const requested = requestOpening(text)
      await wait(0.5)
      await writeDraft(
        { ...exampleRequestedOpening.draft, title: requested.title, teamName: requested.teamName },
        ['title', 'teamName'],
        onDraft,
      )
      await wait(0.3)
      return requested
    },
    async getRequestedOpening(openingId) {
      const found = intakes.get(openingId)
      if (!found) throw new ApiError(404, `/openings/${openingId}/request`)
      return clone(found)
    },
    async answerIntake(openingId, answers, onDraft) {
      const answered = answerIntake(openingId, answers)
      if (answered.draft) {
        await wait(0.35)
        await writeDraft(answered.draft, draftFields, onDraft)
        await wait(0.2)
      }
      return answered
    },
    async getOpening(openingId) {
      return clone(opening(openingId))
    },
    async getOpeningSetup(openingId) {
      return clone(setup(openingId))
    },
    async listLeaders() {
      return clone(exampleLeaders)
    },
    async changeManager(openingId, managerId) {
      const detail = opening(openingId)
      const leader = exampleLeaders.find((person) => person.id === managerId)
      if (!leader) throw new ApiError(400, `/openings/${openingId}/manager`)
      detail.manager = { id: leader.id, name: leader.name }
      return clone(detail)
    },
    async getOpeningText(openingId) {
      return clone(openingText(openingId))
    },
    async getOpeningSources(openingId) {
      return opening(openingId).status === 'draft' ? { total: 0, sources: [] } : clone(exampleSources)
    },
    async saveOpeningText(openingId, text: OpeningText) {
      const path = `/openings/${openingId}/text`
      const found = openingText(openingId)
      if (!found.draft) throw new ApiError(409, path)
      if (!text.title || !text.summary || !text.responsibilities.length || !text.requirements.length) {
        throw new ApiError(400, path)
      }
      found.title = text.title
      found.draft = { ...found.draft, ...clone(text) }
      const detail = opening(openingId)
      detail.title = text.title
      for (const decision of detail.decisions) {
        if (!decision.brief) continue
        decision.brief.summary = text.summary
        decision.title = `Abrir a vaga ${text.title}`
      }
      return clone(found)
    },
    async decide(decisionId, optionId) {
      const owner = data.openings.find((o) => o.decisions.some((d) => d.id === decisionId))
      if (!owner) throw new ApiError(404, `/decisions/${decisionId}`)
      const decision = owner.decisions.find((d) => d.id === decisionId)
      if (!decision?.options.some((o) => o.id === optionId)) {
        throw new ApiError(422, `/decisions/${decisionId}`)
      }
      owner.decisions = owner.decisions.filter((d) => d.id !== decisionId)
      decisions.push({ decisionId, optionId })
    },
    async undoActivity(activityId) {
      const owner = data.openings.find((o) => o.activity.some((a) => a.id === activityId && a.undoable))
      if (!owner) throw new ApiError(404, `/activities/${activityId}`)
      owner.activity = owner.activity.filter((a) => a.id !== activityId)
    },
    async askAgent(openingId, text) {
      const detail = opening(openingId)
      requests.push({ openingId, text })
      const request: OpeningRequest = {
        id: crypto.randomUUID(),
        text,
        author: holder,
        at: now().toISOString(),
        status: 'working',
        answer: null,
        answeredAt: null,
      }
      detail.requests = [request, ...detail.requests]
      const answer = () =>
        Object.assign(request, {
          status: 'answered',
          answer: exampleRequestAnswer,
          answeredAt: now().toISOString(),
        })
      if (thinking > 0) void think().then(answer)
      else answer()
      return clone(request)
    },
    async retryRequest(openingId, requestId) {
      const detail = opening(openingId)
      const request = detail.requests.find((r) => r.id === requestId && r.status === 'failed')
      if (!request) throw new ApiError(409, `/openings/${openingId}/requests/${requestId}/retry`)
      Object.assign(request, {
        status: 'answered',
        answer: exampleRequestAnswer,
        answeredAt: now().toISOString(),
      })
      return clone(request)
    },
    async getApplication(applicationId) {
      return clone(application(applicationId))
    },
    async getApplicationInsider(applicationId) {
      application(applicationId)
      return clone(insiders[applicationId] ?? null)
    },
    async markApplicationInsider(applicationId, personId) {
      const found = application(applicationId)
      await think()
      const marked: Insider = {
        personId,
        name: found.candidate.name,
        markedBy: fixtureSession.person.name,
        readAt: now().toISOString(),
        reading: { suggestion: 'unsure', reason: 'A jornada tem pouco registro na Colmeia.', rows: [] },
      }
      insiders[applicationId] = marked
      return clone(marked)
    },
    async listMine() {
      const readings = exampleReadings()
      return clone({
        openings: data.rows.map((row) => ({
          id: row.id,
          title: row.title,
          team: row.team,
          group: 'open' as const,
          status: 'open' as const,
          createdAt: openedOf(row.id),
          openedAt: openedOf(row.id),
          closedAt: null,
          applications: row.funnel[0]?.count ?? 0,
          hired: 0,
          stages: stagesOf(row.id).map((stage) => ({ ...stage, active: stage.count })),
          newReadings: readings.filter((reading) => reading.openingId === row.id).length,
        })),
        newReadings: readings.length,
        latest: readings[0] ?? null,
        activity: readings.map((reading) => ({
          id: `read:${reading.applicationId}`,
          kind: 'interview_verdict' as const,
          at: reading.at,
          openingTitle: reading.openingTitle,
          name: reading.name,
          stage: reading.stage,
          count: null,
        })),
      })
    },
    async getMine(openingId) {
      const detail = opening(openingId)
      return clone({
        id: detail.id,
        title: detail.title,
        team: detail.team,
        group: 'open' as const,
        status: 'open' as const,
        openedAt: detail.openedAt,
        createdAt: detail.openedAt,
        headcount: 1,
        requestedBy: { id: detail.manager.id, name: detail.manager.name },
        peoplePartner: null,
        workplace: null,
        stages: stagesOf(openingId),
        newReadings: exampleReadings().filter((reading) => reading.openingId === openingId),
        withYou: [],
        withPeopleTeam: { stage: null, people: [] },
        activity: [],
      })
    },
    async getInterviewTranscript(interviewId) {
      if (interviewId !== exampleInterviewId) throw new ApiError(404, `/interviews/${interviewId}/transcript`)
      return [
        { speaker: 'Joana', text: 'Me conta como era a rotina de ligações na loja.', atSeconds: 240 },
        {
          speaker: 'Marina',
          text: 'Eram umas 60 por dia, e a meta era de visitas marcadas.',
          atSeconds: 245,
        },
      ]
    },
    async askAboutApplication(applicationId, text) {
      application(applicationId)
      applicationRequests.push({ applicationId, text })
    },
    async answerTeamQuestion(applicationId, questionId, answer) {
      const path = `/applications/${applicationId}/team-questions/${questionId}/answer`
      const found = application(applicationId).teamQuestions.find((question) => question.id === questionId)
      if (!found) throw new ApiError(404, path)
      if (found.answer !== null) throw new ApiError(409, path)
      found.answer = answer
      answersOf(application(applicationId).opening.id).unshift({
        id: crypto.randomUUID(),
        question: found.question,
        answer,
        at: now().toISOString(),
        by: examplePeople.recruiter.name,
        edited: false,
      })
    },
    async approveForOffer(applicationId) {
      closeApplication(applicationId, 'done')
    },
    async rejectWithFeedback(applicationId) {
      closeApplication(applicationId, 'failed')
    },
    async listConversations() {
      const rows = data.applications.flatMap((item) => {
        const last = item.evidence.messages.at(-1)
        if (!last) return []
        const held = holdOf(item.id)
        const lastOut = item.evidence.messages.findLastIndex((message) => message.from !== 'candidate')
        return [
          {
            applicationId: item.id,
            openingId: item.opening.id,
            candidateName: item.candidate.name,
            openingTitle: item.opening.title,
            stage:
              item.steps.find((step) => step.status === 'current')?.stageId ??
              item.steps[0]?.stageId ??
              'start',
            status: item.id === exampleAdmission.applicationId ? ('hired' as const) : ('active' as const),
            hold: held.takenOverBy ? { by: holder, at: held.takenOverAt } : null,
            last: {
              body: last.text,
              direction: last.from === 'candidate' ? ('inbound' as const) : ('outbound' as const),
              channel: last.channel,
              by: last.from === 'person' ? holder : null,
              at: last.at,
            },
            unanswered: item.evidence.messages.length - 1 - lastOut,
            replyWaiting: item.waitingReply !== null,
            waitingSince: item.evidence.messages[lastOut + 1]?.at ?? item.waitingReply?.at ?? null,
            admission:
              item.id === exampleAdmission.applicationId
                ? { requestId: exampleAdmission.requestId, steps: exampleAdmission.steps }
                : null,
          },
        ]
      })
      rows.sort((a, b) => b.last.at.localeCompare(a.last.at))
      return { viewerId: holder.id, conversations: rows }
    },
    async getConversationHold(openingId, applicationId) {
      const found = application(applicationId)
      if (found.opening.id !== openingId) throw new ApiError(404, `/openings/${openingId}/applications`)
      return clone(holdOf(applicationId))
    },
    async settleContact(applicationId) {
      const found = application(applicationId)
      if (!found.contactOffer) throw new ApiError(409, `/applications/${applicationId}/contact-offer`)
      found.contactOffer = null
    },
    async takeOverConversation(applicationId) {
      if (holdOf(applicationId).takenOverBy === holder.id) return clone(holdOf(applicationId))
      return hold(applicationId, holder)
    },
    async handBackConversation(applicationId) {
      if (!holdOf(applicationId).takenOverBy) {
        throw new ApiError(409, `/applications/${applicationId}/handback`)
      }
      return hold(applicationId, null)
    },
    async writeToCandidate(applicationId, text) {
      const found = application(applicationId)
      const body = text.trim()
      if (!body) throw new ApiError(400, `/applications/${applicationId}/messages`)
      const last = found.evidence.messages.at(-1)
      found.evidence.messages.push({
        id: crypto.randomUUID(),
        channel: last?.channel ?? 'email',
        from: 'person',
        onBehalfOf: holder.name,
        text: body,
        at: now().toISOString(),
      })
      if (holdOf(applicationId).takenOverBy !== holder.id) hold(applicationId, holder)
    },
    async listAssessments() {
      return clone(data.assessments)
    },
    async setPassRule(openingId, stageId, rule) {
      const found = setup(openingId)
      const stage = found.stages.find((s) => s.id === stageId)
      if (!stage) throw new ApiError(404, `/openings/${openingId}/setup/stages/${stageId}`)
      if (!stage.passRule.options.includes(rule)) {
        throw new ApiError(422, `/openings/${openingId}/setup/stages/${stageId}`)
      }
      if (stage.passRule.current === rule) return clone(found)
      const label = `${stage.name} · ${passRuleLabel}`
      const previous = found.changes.find((change) => change.label === label)
      const before = previous ? previous.before : stage.passRule.current
      stage.passRule.current = rule
      found.changes = found.changes.filter((change) => change.label !== label)
      if (before !== rule) found.changes.push({ label, before, after: rule })
      found.draftChanges = found.changes.length > 0 ? found.changes.length : null
      found.test = null
      return clone(found)
    },
    async testOpeningSetup(openingId, sample) {
      const found = draft(openingId)
      found.test = {
        done: sample,
        total: sample,
        results: found.test?.results ?? [],
        flipped: found.test?.flipped ?? 0,
      }
      return clone(found)
    },
    async publishOpeningSetup(openingId) {
      const found = draft(openingId)
      found.draftChanges = null
      found.changes = []
      found.test = null
      return clone(found)
    },
    async setFeedbackChannel(openingId, channel) {
      const found = setup(openingId)
      found.feedbackChannel = channel
      return clone(found)
    },
    async setMessageApproval(openingId, kind, required) {
      const found = setup(openingId)
      found.messageApproval.standard = clone(standardApproval)
      found.messageApproval.now[kind] = required ?? standardApproval[kind]
      return clone(found)
    },
    async getStandardApproval() {
      return clone(standardApproval)
    },
    async setStandardApproval(approval) {
      standardApproval = clone(approval)
      return clone(standardApproval)
    },
    async getWaitingFeedback(openingId) {
      const { title } = opening(openingId)
      const { messageApproval, feedbackChannel } = setup(openingId)
      return clone({
        approval: messageApproval.now.feedback,
        channel: feedbackChannel,
        openingTitle: title,
        subject: `Sua candidatura para ${title}`,
        items: (data.waitingFeedback[openingId] ?? []).filter((item) => !item.approved),
      })
    },
    async sendFeedback(applicationId, text) {
      Object.assign(waitingFeedback(applicationId, 'approve'), { text, approved: true })
    },
    async holdFeedback(applicationId) {
      const held = waitingFeedback(applicationId, 'hold')
      held.approved = false
      return held.sendsAt
    },
    async keepCandidate(applicationId) {
      const kept = waitingFeedback(applicationId, 'keep')
      for (const [openingId, items] of Object.entries(data.waitingFeedback)) {
        data.waitingFeedback[openingId] = items.filter((item) => item !== kept)
      }
    },
    async approveReply(applicationId, draftId, text) {
      const found = waitingReply(applicationId, draftId, 'approve')
      found.evidence.messages.push({
        id: crypto.randomUUID(),
        channel: found.waitingReply?.channel ?? 'email',
        from: 'agent',
        onBehalfOf: found.evidence.messages.findLast((message) => message.onBehalfOf)?.onBehalfOf ?? null,
        text,
        at: now().toISOString(),
      })
      found.waitingReply = null
    },
    async discardReply(applicationId, draftId) {
      waitingReply(applicationId, draftId, 'discard').waitingReply = null
    },
    async setListing(openingId, listed) {
      const found = setup(openingId)
      found.listed = listed
      return clone(found)
    },
    async setQuestions(openingId, questions) {
      const found = setup(openingId)
      found.questions = clone(questions)
      return clone(found)
    },
    async listProspects(openingId) {
      opening(openingId)
      const by = linkedIn.status === 'active' ? { by: 'Joana' } : null
      return clone(
        prospectsOf(openingId)
          .filter((item) => item.status !== 'discarded')
          .map((item) => ({
            ...item,
            linkedIn: !item.hasEmail && item.profileUrl?.includes('linkedin.com/in/') ? by : null,
          })),
      )
    },
    async sendRoom(openingId) {
      opening(openingId)
      return { email: 15, linkedIn: linkedIn.status === 'active' ? 20 : null }
    },
    async searchProspects(openingId) {
      const detail = opening(openingId)
      await think()
      const known = new Set(prospectsOf(openingId).map((item) => item.name))
      const found = exampleProspects(detail.title).filter((item) => !known.has(item.name))
      prospectsOf(openingId).push(...found)
      refreshOutreach(openingId)
      return found.length
    },
    async discardProspect(prospectId) {
      const found = prospect(prospectId)
      found.status = 'discarded'
      for (const [openingId, list] of prospects) if (list.includes(found)) refreshOutreach(openingId)
    },
    async editOutreach(prospectId, draft) {
      const found = prospect(prospectId)
      if (!found.email) throw new ApiError(409, `/prospects/${prospectId}/outreach`)
      found.email = {
        subject: draft.subject,
        opening: draft.opening,
        body: found.email.body.replace(found.email.opening, draft.opening),
        manual: found.email.manual.replace(found.email.opening, draft.opening),
      }
      for (const [openingId, list] of prospects) if (list.includes(found)) refreshOutreach(openingId)
      return clone(found)
    },
    async markContacted(prospectId) {
      const found = prospect(prospectId)
      if (found.status !== 'found') throw new ApiError(409, `/prospects/${prospectId}/contacted`)
      found.status = 'contacted'
      found.contactedAt = now().toISOString()
      for (const [openingId, list] of prospects) if (list.includes(found)) refreshOutreach(openingId)
      return clone(found)
    },
    async listInternalMatches(openingId) {
      return visibleMatches(internalOf(openingId))
    },
    async checkInternalMatches(openingId) {
      await think()
      const list = internalOf(openingId)
      list.checkedAt = now().toISOString()
      return visibleMatches(list)
    },
    async editInternalMatch(matchId, changes) {
      const { list, found } = internalMatch(matchId)
      if (found.status !== 'proposed') throw new ApiError(409, `/internal-matches/${matchId}`)
      if (changes.message !== undefined) {
        found.message = changes.message
        found.aiWritten.message = false
      }
      if (changes.leaderNote !== undefined) {
        found.leaderNote = changes.leaderNote
        found.aiWritten.leaderNote = false
      }
      return visibleMatches(list)
    },
    async inviteInternalMatch(matchId, input) {
      const { list, found } = internalMatch(matchId)
      if (found.status !== 'proposed') throw new ApiError(409, `/internal-matches/${matchId}/invite`)
      found.status = 'invited'
      found.message = input.message
      found.leaderNote = found.leader ? input.leaderNote : null
      found.sentVia = list.canSend ? 'slack' : 'by_hand'
      found.leaderTold = list.canSend && found.leaderNote !== null
      found.decidedBy = (options.holder ?? fixtureSession.person).name
      found.decidedAt = now().toISOString()
      return visibleMatches(list)
    },
    async dismissInternalMatch(matchId) {
      const { list, found } = internalMatch(matchId)
      if (found.status !== 'proposed') throw new ApiError(409, `/internal-matches/${matchId}/dismiss`)
      found.status = 'dismissed'
      return visibleMatches(list)
    },
    async restoreInternalMatch(matchId) {
      const { list, found } = internalMatch(matchId)
      if (found.status !== 'dismissed') throw new ApiError(409, `/internal-matches/${matchId}/restore`)
      found.status = 'proposed'
      return visibleMatches(list)
    },
    async getTalentPool(query) {
      const needle = (query ?? '').trim().toLocaleLowerCase('pt-BR')
      const entries = pool.filter(
        (entry) =>
          !needle ||
          [entry.name, entry.city ?? '', entry.openingTitle, entry.stageName, entry.summary ?? '']
            .join(' ')
            .toLocaleLowerCase('pt-BR')
            .includes(needle),
      )
      return clone({
        windowMonths: 24,
        minScore: 7,
        canPropose: true,
        openings: data.rows.map((row) => ({ id: row.id, title: row.title })),
        entries,
        total: entries.length,
      })
    },
    async proposeFromPool(applicationId, openingId) {
      const entry = pool.find((item) => item.applicationId === applicationId)
      if (!entry) throw new ApiError(404, `/talent-pool/${applicationId}/propose`)
      const list = prospectsOf(openingId)
      if (list.some((item) => item.name === entry.name))
        throw new ApiError(409, `/talent-pool/${applicationId}`)
      const detail = opening(openingId)
      const first = entry.name.split(' ')[0] ?? entry.name
      const text = `Oi, ${first}! Lembramos da sua candidatura para ${entry.openingTitle} e pensamos em você para a vaga de ${detail.title}.`
      list.push({
        id: crypto.randomUUID(),
        name: entry.name,
        city: entry.city,
        headline: `Candidatura para ${entry.openingTitle}, foi até a etapa ${entry.stageName}`,
        profileUrl: null,
        foundVia: 'past_candidate',
        foundWhere: `sua candidatura para ${entry.openingTitle}`,
        why: `Foi até a etapa ${entry.stageName} em ${entry.openingTitle}. Gente escolheu no banco de talentos.`,
        hasEmail: true,
        status: 'found',
        applicationId: null,
        contactedAt: null,
        repliedAt: null,
        channel: null,
        linkedIn: null,
        email: {
          subject: `Vaga de ${detail.title} na Árvore`,
          opening: text,
          body: text,
          manual: text,
          note: text.slice(0, 200),
        },
      })
      refreshOutreach(openingId)
    },
    async approveProspects(openingId, prospectIds) {
      const list = prospectsOf(openingId)
      const chosen = list.filter(
        (item) =>
          prospectIds.includes(item.id) &&
          item.status === 'found' &&
          (item.hasEmail ||
            (linkedIn.status === 'active' && !!item.profileUrl?.includes('linkedin.com/in/'))),
      )
      for (const item of chosen) {
        item.status = 'contacted'
        item.contactedAt = now().toISOString()
      }
      refreshOutreach(openingId)
      return chosen.length
    },
    async getApprovalDelivery() {
      return clone({ delivery: approvalDelivery, slack: true, channels: exampleSlackChannels })
    },
    async setApprovalDelivery(delivery) {
      approvalDelivery = delivery.mode === 'direct' ? { mode: 'direct', channel: null } : clone(delivery)
      return clone(approvalDelivery)
    },
    async getCompanyGuidance() {
      return clone({ company: data.guidance.company })
    },
    async setCompanyGuidance(body) {
      data.guidance.company = guidanceEntry(body)
      return clone({ company: data.guidance.company })
    },
    async getOpeningGuidance(openingId) {
      return clone(openingGuidance(openingId))
    },
    async setOpeningGuidance(openingId, body) {
      data.guidance.openings[opening(openingId).id] = guidanceEntry(body)
      return clone(openingGuidance(openingId))
    },
    async getCandidateAnswers(openingId) {
      return clone({ answers: answersOf(openingId) })
    },
    async changeCandidateAnswer(openingId, answerId, answer) {
      const found = answersOf(openingId).find((entry) => entry.id === answerId)
      if (!found) throw new ApiError(404, `/openings/${openingId}/candidate-answers/${answerId}`)
      Object.assign(found, {
        answer,
        at: now().toISOString(),
        by: examplePeople.recruiter.name,
        edited: true,
      })
      return clone({ answers: answersOf(openingId) })
    },
    async removeCandidateAnswer(openingId, answerId) {
      const list = answersOf(openingId)
      const at = list.findIndex((entry) => entry.id === answerId)
      if (at < 0) throw new ApiError(404, `/openings/${openingId}/candidate-answers/${answerId}`)
      list.splice(at, 1)
      return clone({ answers: list })
    },
    async listOpeningPeople(openingId) {
      opening(openingId)
      return []
    },
    async getRejections(openingId) {
      const found = opening(openingId)
      return clone(data.rejections[found.id] ?? { rejections: [], byStage: [] })
    },
    async addTrial(openingId, trial) {
      const found = setup(openingId)
      const path = `/openings/${openingId}/trials`
      if (found.stages.some((stage) => stage.id === trial.kind)) throw new ApiError(409, path)
      const index = found.stages.findIndex((stage) => stage.id === trial.after)
      if (index < 0 || index >= found.stages.length - 1) throw new ApiError(400, path)
      found.stages.splice(index + 1, 0, trialStage(trial))
      return clone(found)
    },
    async removeTrial(openingId, kind) {
      const found = setup(openingId)
      if (!found.stages.some((stage) => stage.id === kind)) {
        throw new ApiError(404, `/openings/${openingId}/trials/${kind}`)
      }
      found.stages = found.stages.filter((stage) => stage.id !== kind)
      return clone(found)
    },
    async listScenarios() {
      return clone(data.scenarios.filter((scenario) => scenario.status === 'active'))
    },
    async addScenario(input) {
      const parsed = scenarioInputSchema.safeParse(input)
      if (!parsed.success) throw new ApiError(400, '/sales-call/scenarios')
      const scenario: Scenario = { ...parsed.data, id: crypto.randomUUID(), status: 'active' }
      data.scenarios.push(scenario)
      return clone(scenario)
    },
    async removeScenario(scenarioId) {
      const found = data.scenarios.find(
        (scenario) => scenario.id === scenarioId && scenario.status === 'active',
      )
      if (!found) throw new ApiError(404, `/sales-call/scenarios/${scenarioId}`)
      found.status = 'archived'
    },
    async listWritingAssessments() {
      return clone(data.writingAssessments.filter((entry) => entry.status === 'active'))
    },
    async addWritingAssessment(input) {
      const parsed = writingAssessmentInputSchema.safeParse(input)
      if (!parsed.success) throw new ApiError(400, '/writing-assessments')
      const entry: WritingAssessment = {
        ...parsed.data,
        id: crypto.randomUUID(),
        status: 'active',
        check: 'pending',
        openings: [],
        updatedAt: now().toISOString(),
      }
      data.writingAssessments.unshift(entry)
      return clone(entry)
    },
    async updateWritingAssessment(assessmentId, input) {
      const parsed = writingAssessmentInputSchema.safeParse(input)
      if (!parsed.success) throw new ApiError(400, `/writing-assessments/${assessmentId}`)
      const found = data.writingAssessments.find((entry) => entry.id === assessmentId)
      if (!found) throw new ApiError(404, `/writing-assessments/${assessmentId}`)
      Object.assign(found, parsed.data, { check: 'pending', updatedAt: now().toISOString() })
      return clone(found)
    },
    async archiveWritingAssessment(assessmentId) {
      const found = data.writingAssessments.find((entry) => entry.id === assessmentId)
      if (!found) throw new ApiError(404, `/writing-assessments/${assessmentId}`)
      found.status = 'archived'
    },
    async setWritingAssessment(openingId, assessmentId) {
      const found = setup(openingId)
      if (assessmentId !== null) {
        const entry = data.writingAssessments.find((e) => e.id === assessmentId && e.status === 'active')
        if (!entry) throw new ApiError(404, `/writing-assessments/${assessmentId}`)
      }
      found.writingAssessmentId = assessmentId
      return clone(found)
    },
    async getTrialCalls(trialId) {
      const found = data.trialCalls[trialId]
      if (!found) throw new ApiError(404, `/sales-call/trials/${trialId}/calls`)
      return clone(found)
    },
    async getTrialExercise(trialId) {
      if (!data.trialCalls[trialId]) throw new ApiError(404, `/sales-call/trials/${trialId}/exercise`)
      return trialId === exampleSalesCallIds.discountTrial ? clone(exampleTrialExercise) : null
    },
    async listCallPlans() {
      return clone(callPlans)
    },
    async saveCallPlan(openingId, plan) {
      const found = callPlans.find((opening) => opening.openingId === openingId)
      if (!found) throw new ApiError(404, `/sales-call/plans/${openingId}`)
      found.plan = clone(plan)
      return clone(plan)
    },
    async listCallExercises() {
      return clone(callExercises)
    },
    async addCallExercise(input) {
      const entry = { ...clone(input), id: crypto.randomUUID(), status: 'active' as const }
      callExercises.push(entry)
      return clone(entry)
    },
    async removeCallExercise(exerciseId) {
      const index = callExercises.findIndex((entry) => entry.id === exerciseId)
      if (index < 0) throw new ApiError(404, `/sales-call/exercises/${exerciseId}`)
      callExercises.splice(index, 1)
    },
    async previewCallLink(applicationId, until) {
      const row = buildExampleCallBoard(now()).find((item) => item.applicationId === applicationId)
      if (!row || row.state === 'done') throw new ApiError(409, `/applications/${applicationId}/call-link`)
      const day = until.split('-').reverse().slice(0, 2).join('/')
      return {
        waitsReply: false,
        text: `Oi, ${row.candidateName.split(' ')[0]}! A próxima etapa da vaga ${row.openingTitle} é a Ligação simulada. Faça até ${day} às 23h59 por este link: …`,
      }
    },
    async renewCallLink(applicationId, until) {
      await this.previewCallLink(applicationId, until)
      return { sent: true }
    },
    async getCallBoard() {
      return clone(buildExampleCallBoard(now()))
    },
    callAudioUrl(trialId, callId) {
      const found = data.trialCalls[trialId]?.steps.flatMap((step) => step.calls).find((c) => c.id === callId)
      if (!found?.conversationId || typeof URL.createObjectURL !== 'function') return null
      const known = audioUrls.get(callId)
      if (known) return known
      const url = URL.createObjectURL(silentWav(found.durationSeconds ?? 60))
      audioUrls.set(callId, url)
      return url
    },
    async getLinkedIn() {
      return { ...linkedIn }
    },
    async connectLinkedIn() {
      linkedIn.status = 'active'
      linkedIn.connectedAt = now().toISOString()
      linkedIn.session = {
        state: 'ok',
        lastOkAt: now().toISOString(),
        lastFailedAt: null,
        failingSince: null,
        profile: { name: 'Joana Prado', url: 'https://www.linkedin.com/in/joana-prado-exemplo/' },
      }
      return 'https://example.org/linkedin-login'
    },
    async disconnectLinkedIn() {
      linkedIn.status = null
      linkedIn.connectedAt = null
      linkedIn.session = null
      return true
    },
    async getMailbox(): Promise<Mailbox> {
      const connectedAt = mailboxStore.get()
      return {
        available: true,
        connected: connectedAt !== null,
        email: connectedAt ? mockMailboxEmail : null,
        connectedAt,
        needsReconnect: false,
      }
    },
    async disconnectMailbox() {
      const was = mailboxStore.get() !== null
      mailboxStore.set(null)
      return was
    },
    mailboxConnectUrl() {
      mailboxStore.set(now().toISOString())
      return '/?mailbox=connected'
    },
    async listChallenges(scope = 'active') {
      settleChecks()
      const shown = scope === 'all' ? ['draft', 'checking', 'error', 'active'] : ['active']
      return clone(data.challenges.filter((challenge) => shown.includes(challenge.status)))
    },
    async importChallenge(file) {
      const name = file instanceof File ? file.name : 'desafio.zip'
      if (!name.toLowerCase().endsWith('.zip')) throw new ChallengeImportError('not_zip', [])
      if (file.size > challengeZipBytes) throw new ChallengeImportError('too_large', [])
      if (/sem-enunciado/i.test(name)) throw new ChallengeImportError('missing_brief', [])
      const title =
        name
          .replace(/\.zip$/i, '')
          .replace(/[-_]+/g, ' ')
          .trim() || 'Desafio importado'
      const challenge: Challenge = {
        id: crypto.randomUUID(),
        title: title.charAt(0).toUpperCase() + title.slice(1),
        brief: 'Enunciado lido do README.md.',
        starterFiles: [{ path: 'src/index.ts' }],
        setupCommand: null,
        hiddenFiles: [{ path: '.colmeia-checks/index.test.ts' }],
        checks: [{ name: 'Testes escondidos', command: 'npx vitest run .colmeia-checks' }],
        rubric: 'Investigou a causa antes de corrigir.',
        model: 'anthropic/claude-sonnet-5.5',
        durationMinutes: 90,
        budgetUsd: 5,
        status: 'checking',
        checkReport: null,
        createdAt: now().toISOString(),
      }
      data.challenges.push(challenge)
      checkStarts.set(challenge.id, now().getTime())
      return clone({ challenge, ignored: ['.DS_Store', 'node_modules/.package-lock.json'] })
    },
    async checkChallenge(challengeId) {
      const found = data.challenges.find((challenge) => challenge.id === challengeId)
      if (!found) throw new ApiError(404, `/coding/challenges/${challengeId}/check`)
      if (found.status !== 'draft' && found.status !== 'error')
        throw new ApiError(409, `/coding/challenges/${challengeId}/check`)
      found.status = 'checking'
      found.checkReport = null
      checkStarts.set(found.id, now().getTime())
      return clone(found)
    },
    async publishChallenge(challengeId) {
      const found = data.challenges.find((challenge) => challenge.id === challengeId)
      if (!found) throw new ApiError(404, `/coding/challenges/${challengeId}/publish`)
      if (found.status !== 'draft' || !found.checkReport?.items.every((item) => item.ok))
        throw new ApiError(409, `/coding/challenges/${challengeId}/publish`)
      found.status = 'active'
      return clone(found)
    },
    async unpublishChallenge(challengeId) {
      const found = data.challenges.find((item) => item.id === challengeId)
      if (found?.status !== 'active') throw new ApiError(409, `/coding/challenges/${challengeId}/unpublish`)
      found.status = 'draft'
      return clone(found)
    },
    async getChallenge(challengeId) {
      const found = data.challenges.find((item) => item.id === challengeId)
      if (!found) throw new ApiError(404, `/coding/challenges/${challengeId}`)
      const filled = (files: Challenge['starterFiles']) => files.map(({ path }) => ({ path, content: '' }))
      return clone({
        ...found,
        starterFiles: filled(found.starterFiles),
        hiddenFiles: filled(found.hiddenFiles),
        referenceFiles: [],
      })
    },
    async saveChallenge(challengeId, settings) {
      const found = data.challenges.find((item) => item.id === challengeId)
      if (!found) throw new ApiError(404, `/coding/challenges/${challengeId}`)
      const recheck = JSON.stringify(found.checks) !== JSON.stringify(settings.checks)
      if (recheck && found.status === 'active') throw new ApiError(409, `/coding/challenges/${challengeId}`)
      Object.assign(found, settings, recheck ? { checkReport: null } : {})
      return this.getChallenge(challengeId)
    },
    async addChallenge(input) {
      const parsed = challengeInputSchema.safeParse(input)
      if (!parsed.success) throw new ApiError(400, '/coding/challenges')
      const challenge: Challenge = {
        ...parsed.data,
        ...unclassified,
        id: crypto.randomUUID(),
        status: 'active',
        checkReport: null,
        createdAt: now().toISOString(),
      }
      data.challenges.push(challenge)
      return clone(challenge)
    },
    async archiveChallenge(challengeId) {
      const found = data.challenges.find(
        (challenge) => challenge.id === challengeId && challenge.status === 'active',
      )
      if (!found) throw new ApiError(404, `/coding/challenges/${challengeId}`)
      found.status = 'archived'
    },
    async getCodingSpend() {
      return 38.2
    },
    async getPrepKit() {
      return clone({ kit: prepKit, standard: buildExamplePrepKit() })
    },
    async getCodingEnvironment() {
      const last = { at: new Date(now().getTime() - 4 * 60_000).toISOString(), ok: true }
      return { ready: true, open: data.liveSessions.length, ai: { last, spentUsd: 38.2, limitUsd: 200 } }
    },
    async listCodingActivity() {
      return buildExampleActivity(now(), holder.name)
    },
    async savePrepKit(kit) {
      const parsed = prepKitSchema.safeParse(kit)
      if (!parsed.success) throw new ApiError(400, '/coding/prep')
      const practice = parsed.data.practice
      if (practice.enabled && practice.mode === 'challenge') {
        const challenge = data.challenges.find((item) => item.id === practice.challengeId)
        if (challenge?.status !== 'active') throw new ApiError(422, '/coding/prep')
      }
      prepKit = clone(parsed.data)
      return clone(prepKit)
    },
    async getCodingTrial(trialId) {
      const found = data.codingAttempts[trialId]
      if (!found) throw new ApiError(404, `/coding/trials/${trialId}`)
      return clone({ attempts: found, prep: buildExamplePrepReport(found) })
    },
    async getCodingRecording(sessionId, agent = 'main') {
      const found = Object.values(data.codingAttempts)
        .flat()
        .find((attempt) => attempt.id === sessionId)
      const recorded =
        agent === 'main'
          ? found?.hasRecording
          : found?.agents.some((item) => item.key === agent && item.hasRecording)
      if (!found || !recorded) throw new ApiError(404, `/coding/sessions/${sessionId}/recording`)
      return exampleRecording(found)
    },
    async reviewCodingAttempt(sessionId, review) {
      const path = `/coding/sessions/${sessionId}/review`
      const attempt = doneAttempt(sessionId, path)
      const parsed = codingReviewInputSchema.safeParse(review)
      if (!parsed.success) throw new ApiError(400, path)
      const criteria = new Set(attempt.evaluation?.criteria.map((item) => item.label))
      const traps = new Set(attempt.traps.map((trap) => trap.label))
      if (
        !parsed.data.criteria.every((item) => criteria.has(item.label)) ||
        !parsed.data.traps.every((trap) => traps.has(trap.label))
      )
        throw new ApiError(422, path)
      const at = now().toISOString()
      const reviewer = fixtureSession.person
      const previous = attempt.reviews.find((item) => item.reviewerId === reviewer.id)
      const next = {
        ...parsed.data,
        comment: parsed.data.comment?.trim() || null,
        reviewerId: reviewer.id,
        reviewerName: reviewer.name,
        createdAt: previous?.createdAt ?? at,
        updatedAt: at,
      }
      attempt.reviews = previous
        ? attempt.reviews.map((item) => (item === previous ? next : item))
        : [...attempt.reviews, next]
      attempt.reviewerScore = meanReviewScore(attempt.reviews)
      return clone({ reviews: attempt.reviews, reviewerScore: attempt.reviewerScore })
    },
    async setCodingPlan(trialId, plan) {
      const path = `/coding/trials/${trialId}/plan`
      const owner = data.applications.find((item) => item.codingTrial?.id === trialId)
      if (!owner?.codingTrial) throw new ApiError(404, path)
      const ids = plan.challengeIds
      const minutesOk =
        Number.isInteger(plan.minutes) && plan.minutes >= planMinutes.min && plan.minutes <= planMinutes.max
      if (
        ids.length < 1 ||
        ids.length > maxPlannedChallenges ||
        new Set(ids).size !== ids.length ||
        !minutesOk
      )
        throw new ApiError(400, path)
      if (owner.codingTrial.status !== 'invited' || owner.codingTrial.started) throw new ApiError(409, path)
      const published = (id: string) =>
        data.challenges.some((challenge) => challenge.id === id && challenge.status === 'active')
      if (!ids.every(published)) throw new ApiError(422, path)
      owner.codingTrial.plan = { ...plan, challengeIds: [...ids] }
      return clone(owner.codingTrial.plan)
    },
    async listRecentPlans() {
      return data.applications.flatMap((item) =>
        item.codingTrial?.plan
          ? [
              {
                trialId: item.codingTrial.id,
                openingTitle: item.opening.title,
                challengeIds: [...item.codingTrial.plan.challengeIds],
                minutes: item.codingTrial.plan.minutes,
                locale: item.codingTrial.plan.locale,
                format: item.codingTrial.plan.format,
                model: item.codingTrial.plan.model,
                budgetUsd: item.codingTrial.plan.budgetUsd,
              },
            ]
          : [],
      )
    },
    async previewCodingNotice(applicationId) {
      const path = `/applications/${applicationId}/coding-notice`
      const owner = data.applications.find((item) => item.id === applicationId)
      if (owner?.codingTrial?.status !== 'invited') throw new ApiError(409, path)
      const locale = owner.codingTrial.plan?.locale ?? 'pt'
      const first = owner.candidate.name.split(' ')[0]
      return {
        locale,
        whatsappClosed: false,
        hasEmail: true,
        text:
          locale === 'en'
            ? `Hi, ${first}! The next step for ${owner.opening.title} is the coding interview. The link is the one we already sent you.`
            : `Oi, ${first}! A próxima etapa da vaga ${owner.opening.title} é a Entrevista de código. O link é o mesmo que já enviamos.`,
      }
    },
    async sendCodingNotice(applicationId) {
      await this.previewCodingNotice(applicationId)
    },
    async generateCodingDefense(sessionId) {
      const attempt = doneAttempt(sessionId, `/coding/sessions/${sessionId}/defense`)
      await think()
      attempt.defense = {
        questions: [
          {
            question: 'Qual foi o primeiro sinal de que a causa não estava onde o enunciado apontava?',
            why: 'A pessoa investigou antes de corrigir. Vale ouvir o caminho até a causa.',
            goodAnswer: 'Conta o que leu ou rodou primeiro e como isso descartou a hipótese óbvia.',
          },
          {
            question:
              'Você mudou um dado de exemplo durante a prova. Por que, e o que faria num sistema real?',
            why: 'A mudança no dado é uma das armadilhas do desafio.',
            goodAnswer: 'Reconhece que mexer no dado esconde o defeito e diz que corrigiria o código.',
          },
          {
            question: 'Como você trataria uma reserva sem data?',
            why: 'A armadilha da reserva sem data passou sem teste.',
            goodAnswer: 'Propõe uma regra explícita para o caso e um teste que a prove.',
          },
        ],
        generatedAt: now().toISOString(),
      }
      return clone(attempt.defense)
    },
    async decideCodingAttempt(sessionId, decision) {
      const path = `/coding/sessions/${sessionId}/decision`
      const attempt = doneAttempt(sessionId, path)
      if (attempt.decision === 'advance' || attempt.decision === 'reject') throw new ApiError(409, path)
      attempt.decision = decision
      attempt.decidedBy = fixtureSession.person.id
      attempt.decidedAt = now().toISOString()
      return { decision: attempt.decision, decidedBy: attempt.decidedBy, decidedAt: attempt.decidedAt }
    },
    async listCodingInvitable() {
      return data.applications.flatMap((item) =>
        item.codingTrial?.status === 'invited' && !item.codingTrial.started
          ? [
              {
                applicationId: item.id,
                candidateName: item.candidate.name,
                openingTitle: item.opening.title,
                stageName: 'Prova de código',
                waiting: true,
                whatsappClosed: false,
                hasEmail: true,
              },
            ]
          : [],
      )
    },
    async getCodingSetup(trialId) {
      const plan = data.applications.find((item) => item.codingTrial?.id === trialId)?.codingTrial?.plan
      if (!plan) throw new ApiError(404, `/coding/trials/${trialId}/plan`)
      return clone({ ...plan, scheduledAt: null })
    },
    async previewCodingInvite(applicationId, plan) {
      const notice = await this.previewCodingNotice(applicationId)
      return { ...notice, locale: plan.locale }
    },
    async sendCodingInvites(applicationIds, plan) {
      return Promise.all(
        applicationIds.map(async (applicationId) => {
          const trial = data.applications.find((item) => item.id === applicationId)?.codingTrial
          if (!trial) return { applicationId, outcome: 'failed' as const }
          await this.setCodingPlan(trial.id, plan)
          return { applicationId, outcome: 'sent' as const }
        }),
      )
    },
    async getCodingBoard() {
      const rows = data.applications.flatMap((item): CodingBoardRow[] => {
        const trial = item.codingTrial
        if (!trial) return []
        const planned = (trial.plan?.challengeIds ?? []).flatMap(
          (id) => data.challenges.find((challenge) => challenge.id === id) ?? [],
        )
        const live = data.liveSessions.find(
          ({ attempt }) => attempt.trialId === trial.id && attempt.status === 'running',
        )?.attempt
        const at = now().getTime()
        return [
          {
            trialId: trial.id,
            applicationId: item.id,
            openingId: item.opening.id,
            openingTitle: item.opening.title,
            candidateName: item.candidate.name,
            state: live ? 'live' : trial.status === 'done' ? 'review' : trial.started ? 'live' : 'waiting',
            challenges: planned.map((challenge) => challenge.title),
            format: trial.plan?.format ?? 'home',
            minutes: trial.plan?.minutes ?? null,
            position: live?.position ?? 0,
            spentUsd: live?.spentUsd ?? 0,
            budgetUsd: trial.plan?.budgetUsd ?? null,
            invitedAt: new Date(at - 3 * 86_400_000).toISOString(),
            expiresAt: new Date(at + 4 * 86_400_000).toISOString(),
            scheduledAt: trial.plan?.scheduledAt ?? null,
            startedAt: trial.started ? new Date(at - 7_200_000).toISOString() : null,
            finishedAt: trial.status === 'done' ? new Date(at - 3_600_000).toISOString() : null,
            passed: trial.status === 'done' ? 4 : 0,
            checks: trial.status === 'done' ? 6 : 0,
            decision: null,
            reviewed: 0,
            reviewedByMe: false,
            liveAttemptId: live?.id ?? null,
          },
        ]
      })
      const took = rows.filter((row) => row.challenges.length > 0)
      return clone({
        rows,
        sets: took.map((row) => ({
          challenges: row.challenges,
          invited: 1,
          took: row.startedAt ? 1 : 0,
          reviewed: 0,
          advanced: 0,
          lastInvitedAt: row.invitedAt,
          lastTrialId: row.trialId,
        })),
        week: {
          invited: rows.length,
          notStarted: rows.filter((row) => row.state === 'waiting').length,
        },
        month: { spentUsd: 12.4, limitUsd: 200 },
      })
    },
    async listLiveAttempts() {
      return clone(
        data.liveSessions
          .map((session) => session.attempt)
          .filter((attempt) => attempt.status !== 'done' && attempt.status !== 'failed'),
      )
    },
    async getLiveSession(sessionId) {
      const { attempt, events, aiCalls, remarks, setup, agents, traps } = liveSession(sessionId)
      return clone({
        attempt,
        events,
        aiCalls,
        remarks,
        setup,
        agents,
        traps,
        readOnly: false,
        interviewers: [],
      })
    },
    async getBroughtSetup() {
      return clone(exampleBroughtSetup)
    },
    async extendAttempt(sessionId, minutes) {
      const session = openLive(sessionId)
      if (!Number.isInteger(minutes) || minutes < 5 || minutes > 60)
        throw new ApiError(400, `/coding/sessions/${sessionId}/extend`)
      if (session.attempt.extraMinutes + minutes > maxExtraMinutes)
        throw new ApiError(422, `/coding/sessions/${sessionId}/extend`)
      session.attempt.extraMinutes += minutes
      session.attempt.deadlineAt = new Date(
        Date.parse(session.attempt.deadlineAt) + minutes * 60_000,
      ).toISOString()
      logLive(session, 'extend', { minutes })
      return clone(session.attempt)
    },
    async cutAttemptAi(sessionId) {
      const session = openLive(sessionId)
      if (session.attempt.aiCut) return clone(session.attempt)
      session.attempt.aiCut = true
      session.attempt.aiCutAt = now().toISOString()
      logLive(session, 'cut_ai')
      return clone(session.attempt)
    },
    async releaseAttemptBrowser(sessionId) {
      const session = openLive(sessionId)
      if (session.attempt.browserReleased) return clone(session.attempt)
      session.attempt.browserReleased = true
      logLive(session, 'browser_release')
      return clone(session.attempt)
    },
    async endAttempt(sessionId) {
      const session = liveSession(sessionId)
      if (session.attempt.status !== 'running') throw new ApiError(409, `/coding/sessions/${sessionId}/end`)
      session.attempt.status = 'grading'
      session.attempt.submittedAt = now().toISOString()
      logLive(session, 'end')
      return clone(session.attempt)
    },
    async sendAttemptMessage(sessionId, text) {
      remarkLive(sessionId, 'message', text)
    },
    async addAttemptNote(sessionId, text, atSeconds) {
      remarkLive(sessionId, 'note', text, atSeconds)
    },
    async getAttemptAgents(sessionId) {
      return clone(runningLive(sessionId, 'agents').working)
    },
    async getAttemptChanges(sessionId, agent) {
      const session = runningLive(sessionId, 'changes')
      return agent === 'main' ? session.diff : ''
    },
    async getAttemptFiles(sessionId) {
      return runningLive(sessionId, 'files').files.map(({ path, content }) => ({
        path,
        size: content.length,
        mtime: 1,
      }))
    },
    async getAttemptFile(sessionId, path) {
      const file = runningLive(sessionId, 'file').files.find((item) => item.path === path)
      if (!file) throw new ApiError(404, `/coding/sessions/${sessionId}/file`)
      return { ...file, size: file.content.length, mtime: 1, tooLarge: false, binary: false }
    },
    attemptFileUrl: () => '',
    attemptBrowser(sessionId) {
      const { browser } = liveSession(sessionId)
      return {
        kind: 'replay',
        load: async () => {
          const empty = { ...noBrowser, linked: true }
          if (!browser) return empty
          const { exampleBrowserImage: image } = await import('./example-browser.js')
          const screen = { image, url: 'localhost:5173/', title: 'Estoque de livros' }
          return { ...empty, agentOpen: true, screens: { own: screen, agent: screen } }
        },
      }
    },
    attemptTerminal(sessionId, _origin, agent) {
      const session = liveSession(sessionId)
      return { kind: 'replay', text: agent === 'main' ? session.terminal : session.secondTerminal }
    },
    async personNames() {
      return Object.fromEntries(
        [...Object.values(examplePeople), holder].map((person) => [person.id, person.name]),
      )
    },
  }
}
