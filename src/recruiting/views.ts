import { createHash } from 'node:crypto'
import type { CoreStore } from '../core/store.js'
import type { Viewer } from '../core/types.js'
import { canAct, isPeopleTeam } from '../flows/policy.js'
import { recruitingTemplate } from '../flows/recruiting.js'
import type { Stage, StepOwner } from '../flows/types.js'
import {
  firstName,
  RecruitingError,
  SUMMARY_MAX,
  shorten,
  stageAfterScreening,
  viewerReader,
} from './context.js'
import { teamQuestionsOf } from './conversation.js'
import { isUndoable } from './funnel.js'
import type { InsiderService } from './internal/applicant.js'
import { approvalOf } from './message-approval.js'
import type { InterviewRecorder } from './recorder/service.js'
import type { InterviewRecording, InterviewRecordingStore } from './recorder/store.js'
import type { OpeningRequest } from './requests.js'
import type { RecruitingServices } from './services.js'
import { formatLocal } from './slots.js'
import { sourceLabels } from './sources.js'
import type { SourcingService } from './sourcing/service.js'
import type { ProspectStore } from './sourcing/store.js'
import type { Prospect } from './sourcing/types.js'
import type { RecruitingStore, StageCount } from './store.js'
import { timelineOf } from './timeline.js'
import {
  type Application,
  type ApplicationEvent,
  answersOf,
  type Opening,
  type OpeningDraft,
  type OpeningStatus,
  type TrialStatus,
} from './types.js'

export const viewStatuses = ['open', 'draft', 'closed'] as const
export type ViewStatus = (typeof viewStatuses)[number]

const REQUESTS_SHOWN = 20

type PersonRef = { id: string; name: string }
type AgentAction = 'source' | 'screen' | 'grade' | 'message' | 'call' | 'schedule'
type StageActor = { type: 'agent'; action: AgentAction } | { type: 'person'; person: PersonRef }
type Subject = { leaderId: string | null; isLeaderAbove: boolean }
type ActivityKind = 'call' | 'schedule' | 'filter' | 'search' | 'message' | 'grade' | 'other'
type ApprovalKind = 'reject_with_feedback' | 'internal_candidate' | 'pay_outside_range' | 'offer' | 'other'

const FINALISTS_PER_SEAT = 3

const agentActions: Record<string, AgentAction> = {
  screening: 'screen',
  assessment: 'grade',
  conversation: 'message',
}

const approvalKinds: Record<string, ApprovalKind> = {
  send_feedback: 'reject_with_feedback',
  offer: 'offer',
}

export const viewStatusOf = (status: OpeningStatus): ViewStatus =>
  status === 'open' ? 'open' : status === 'closed' ? 'closed' : 'draft'

type SamePerson = { applicationId: string; candidateName: string; prospect: Prospect }

export type InterviewVerdictWait = {
  application: Application & { candidate: { name: string } }
  stage: Stage
  next: Stage
  suggestion: 'advance' | 'reject' | 'unsure'
  reason: string
  at: string
}

export async function waitingVerdicts(
  store: Pick<RecruitingStore, 'listEvents'>,
  opening: Opening,
  applications: (Application & { candidate: { name: string } })[],
  owns: (stage: Stage) => boolean = () => true,
): Promise<InterviewVerdictWait[]> {
  if (opening.status !== 'open') return []
  const waiting: InterviewVerdictWait[] = []
  for (const application of applications) {
    if (application.status !== 'active') continue
    const index = opening.stages.findIndex((s) => s.key === application.stage)
    const stage = opening.stages[index]
    const next = opening.stages[index + 1]
    if (!stage?.schedulesInterview || !next || stage.owner === 'agent' || !owns(stage)) continue
    const verdict = (await store.listEvents(application.id)).findLast(
      (event) => event.type === 'interview_verdict' && event.data.stage === stage.key,
    )
    const suggestion = verdict?.data.suggestion
    if (!verdict || (suggestion !== 'advance' && suggestion !== 'reject' && suggestion !== 'unsure')) continue
    waiting.push({
      application,
      stage,
      next,
      suggestion,
      reason: String(verdict.data.reason ?? ''),
      at: verdict.occurredAt,
    })
  }
  return waiting
}

type InsiderWait = {
  application: Application & { candidate: { name: string } }
  suggestion: 'advance' | 'reject' | 'unsure'
  reason: string
  at: string
}

const insiderLead = {
  advance: 'Já trabalha na empresa. A IA leu a jornada e sugere seguir',
  reject: 'Já trabalha na empresa. A IA leu a jornada e sugere não seguir',
  unsure: 'Já trabalha na empresa. A IA leu a jornada e não tem certeza',
} as const

const verdictLead = {
  advance: 'A IA leu a entrevista e sugere seguir',
  reject: 'A IA leu a entrevista e sugere reprovar',
  unsure: 'A IA leu a entrevista e não tem certeza',
} as const

export function decisionId(key: string): string {
  const hex = createHash('sha256').update(key).digest('hex')
  const variant = (8 + (Number.parseInt(hex.charAt(16), 16) % 4)).toString(16)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

const decimal = (value: number) => String(value).replace('.', ',')
const trialStatusLabels: Record<TrialStatus, string> = {
  invited: 'link enviado',
  done: 'feita',
  failed: 'não concluída',
  expired: 'prazo vencido',
}
const plural = (count: number, one: string, other: string) => (count === 1 ? one : other)
const clip = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`

function closureCause(
  application: Application,
  byAgent: boolean,
  assessmentStage: Stage | undefined,
): 'profile' | 'score' | 'stated' {
  if (byAgent && application.rejectedStage === 'screening') return 'profile'
  if (byAgent && application.rejectedStage === assessmentStage?.key && application.score !== null)
    return 'score'
  return 'stated'
}

function positionOf(opening: Opening, stage: string, status: string): number {
  if (status === 'hired') return opening.stages.length - 1
  return Math.max(
    0,
    opening.stages.findIndex((s) => s.key === stage),
  )
}

function reachedPerStage(opening: Opening, counts: StageCount[]): number[] {
  return opening.stages.map((_, index) =>
    counts
      .filter((c) => c.status !== 'withdrawn' && positionOf(opening, c.stage, c.status) >= index)
      .reduce((sum, c) => sum + c.count, 0),
  )
}

function previewOf(opening: Opening, waiting: (Application & { candidate: { name: string } })[]) {
  const first = waiting.find((application) => application.feedback)
  if (!first?.feedback) return undefined
  return {
    to: first.candidate.name,
    body: first.feedback,
    more: waiting.length - 1,
    channel: opening.feedbackChannel,
    kind: 'feedback' as const,
  }
}

const inStage = (counts: StageCount[], stage: string) =>
  counts
    .filter((c) => c.stage === stage && (c.status === 'active' || c.status === 'hired'))
    .reduce((sum, c) => sum + c.count, 0)

const activeAt = (counts: StageCount[], stage: string) =>
  counts.filter((c) => c.stage === stage && c.status === 'active').reduce((sum, c) => sum + c.count, 0)

const totalWith = (counts: StageCount[], status: string) =>
  counts.filter((c) => c.status === status).reduce((sum, c) => sum + c.count, 0)

function goalStageIndex(opening: Opening): number {
  const leader = opening.stages.findIndex((stage) => stage.owner === 'leader')
  return leader >= 0 ? leader : opening.stages.length - 1
}

const awaitsScreening = (opening: Opening, application: Application) =>
  application.status === 'active' &&
  application.screenedAt !== null &&
  application.stage === opening.stages[0]?.key

function activityKind(event: ApplicationEvent): ActivityKind {
  if (event.type === 'sourcing_found') return 'search'
  if (event.type === 'sourcing_contacted' || event.type === 'sourcing_reply' || event.type === 'sourced')
    return 'message'
  if (event.type === 'screened' && event.data.passed === null) return 'other'
  if (event.type === 'screened')
    return event.data.passed === false && !('score' in event.data) ? 'filter' : 'grade'
  if (event.type === 'interview_scheduled' || event.type === 'interview_rescheduled') return 'schedule'
  if (event.type === 'interview_recorded') return 'grade'
  if (event.type === 'message_sent' || event.type === 'contacted') return 'message'
  if (event.type === 'rejected') return 'filter'
  return 'other'
}

const replyLines: Partial<Record<Prospect['status'], string>> = {
  interested: 'topou e recebeu o link da inscrição',
  declined: 'respondeu que não é o momento',
  applied: 'se inscreveu pelo link',
  contacted: 'respondeu o e-mail com uma pergunta',
}

const recorderFailures: Record<string, string> = {
  no_meeting_link: 'A entrevista não tem link do Meet.',
  request_to_join_denied: 'Ninguém deixou o gravador entrar na sala.',
  waiting_room_timeout_exceeded: 'O gravador ficou na sala de espera e ninguém o admitiu.',
  meeting_not_found: 'O link do Meet não abriu.',
  meeting_ended_before_bot_joined: 'A conversa acabou antes de o gravador entrar.',
  bot_login_attempt_failed: 'O gravador não conseguiu entrar com a conta dele.',
  login_required: 'O gravador não conseguiu entrar com a conta dele.',
  blocked_by_captcha: 'O Meet barrou o gravador.',
  save_failed: 'A gravação não chegou à Colmeia.',
  erased_at_recorder: 'A gravação foi apagada antes de chegar à Colmeia.',
}

export function recorderFailureText(failure: string | null): string | null {
  if (!failure) return null
  return recorderFailures[failure] ?? 'O gravador não conseguiu gravar esta conversa.'
}

function recordingStatusOf(recording: InterviewRecording | undefined, recorderOn: boolean) {
  if (recording) return recording.status
  return recorderOn ? ('scheduled' as const) : ('off' as const)
}

function foundLine(count: number, waiting: number): string {
  const found = plural(count, 'Achou 1 pessoa', `Achou ${count} pessoas`)
  if (waiting === 0) return `${found} com o perfil da vaga`
  if (waiting === count) return `${found} · ${plural(count, 'espera seu ok', 'esperam seu ok')}`
  return `${found} · ${plural(waiting, '1 espera seu ok', `${waiting} esperam seu ok`)}`
}

function dayKey(at: string, offsetMinutes: number): string {
  return new Date(Date.parse(at) + offsetMinutes * 60_000).toISOString().slice(0, 10)
}

export function sourcingActivity(
  openingId: string,
  prospects: readonly Prospect[],
  offsetMinutes: number,
): ApplicationEvent[] {
  const groups = new Map<string, { type: string; at: string; count: number; waiting: number }>()
  const bump = (key: string, type: string, at: string, waiting = false) => {
    const group = groups.get(key) ?? { type, at, count: 0, waiting: 0 }
    group.count++
    if (waiting) group.waiting++
    if (at > group.at) group.at = at
    groups.set(key, group)
  }
  for (const prospect of prospects) {
    if (prospect.foundVia === 'web_search' || prospect.foundVia === 'linkedin_search') {
      bump(
        `found:${dayKey(prospect.createdAt, offsetMinutes)}`,
        'sourcing_found',
        prospect.createdAt,
        prospect.status === 'found',
      )
    }
    if (prospect.contactedAt && prospect.approvedBy === null && prospect.channel !== 'by_hand') {
      continue
    }
    if (prospect.contactedAt) {
      const kind = prospect.thread ? 'contacted' : prospect.channel === 'linkedin' ? 'invited' : 'by_hand'
      bump(`${kind}:${dayKey(prospect.contactedAt, offsetMinutes)}`, `sourcing_${kind}`, prospect.contactedAt)
    }
  }
  const grouped = [...groups.entries()].map(([key, group]) => ({
    id: decisionId(`activity:${openingId}:${key}`),
    applicationId: '',
    type: group.type === 'sourcing_found' ? group.type : 'sourcing_contacted',
    actorId: null,
    summary:
      group.type === 'sourcing_found'
        ? foundLine(group.count, group.waiting)
        : group.type === 'sourcing_invited'
          ? plural(
              group.count,
              'Mandou convite no LinkedIn para 1 pessoa',
              `Mandou convite no LinkedIn para ${group.count} pessoas`,
            )
          : group.type === 'sourcing_by_hand'
            ? plural(
                group.count,
                'A Gente abordou 1 pessoa pelo perfil, com a mensagem da IA',
                `A Gente abordou ${group.count} pessoas pelo perfil, com a mensagem da IA`,
              )
            : plural(
                group.count,
                'Mandou o primeiro e-mail para 1 pessoa',
                `Mandou o primeiro e-mail para ${group.count} pessoas`,
              ),
    data: {},
    occurredAt: group.at,
  }))
  const replies = prospects.flatMap((prospect) => {
    const line = replyLines[prospect.status]
    if (!prospect.repliedAt || !line || prospect.status === 'applied') return []
    return [
      {
        id: decisionId(`activity:${openingId}:reply:${prospect.id}`),
        applicationId: '',
        type: 'sourcing_reply',
        actorId: null,
        summary: `${firstName(prospect.name)} ${line}`,
        data: {},
        occurredAt: prospect.repliedAt,
      },
    ]
  })
  const onItsOwn = prospects.flatMap((prospect) => {
    if (!prospect.contactedAt || prospect.approvedBy !== null || prospect.channel === 'by_hand') return []
    return [
      {
        id: decisionId(`activity:${openingId}:sent:${prospect.id}`),
        applicationId: '',
        type: 'sourcing_contacted',
        actorId: null,
        summary:
          prospect.channel === 'linkedin'
            ? `Mandou convite no LinkedIn para ${prospect.name}`
            : `Mandou o primeiro e-mail para ${prospect.name}`,
        data: {},
        occurredAt: prospect.contactedAt,
      },
    ]
  })
  return [...grouped, ...onItsOwn, ...replies]
}

export class RecruitingViews {
  constructor(
    private readonly services: RecruitingServices,
    private readonly store: RecruitingStore,
    private readonly core: CoreStore,
    private readonly prospects?: ProspectStore,
    private readonly sourcing?: SourcingService | null,
    private readonly recordings?: { store: InterviewRecordingStore; recorder: InterviewRecorder | null },
    private readonly insiders?: InsiderService,
  ) {}

  private async insiderWaits(
    viewer: Viewer,
    opening: Opening,
    applications: (Application & { candidate: { name: string } })[],
  ): Promise<InsiderWait[]> {
    if (!this.insiders || !isPeopleTeam(viewer) || opening.status !== 'open') return []
    const awaiting = applications.filter((application) => awaitsScreening(opening, application))
    const rows = await this.insiders.rows(awaiting.map((application) => application.id))
    const waits: InsiderWait[] = []
    for (const application of awaiting) {
      const row = rows.get(application.id)
      if (!row) continue
      const reading = await this.insiders.readingFor(viewer, row)
      waits.push({
        application,
        suggestion: reading?.suggestion ?? 'unsure',
        reason: reading?.reason ?? 'A IA ainda não leu a jornada desta pessoa na empresa.',
        at: row.readAt ?? application.updatedAt,
      })
    }
    return waits
  }

  private async interviewsOf(viewer: Viewer, application: Application, opening: Opening) {
    const interviews = (await this.store.listInterviews(application.id)).filter(
      (interview) => interview.status === 'scheduled',
    )
    if (interviews.length === 0) return []
    const recordings = new Map(
      ((await this.recordings?.store.ofApplication(application.id)) ?? []).map((recording) => [
        recording.interviewId,
        recording,
      ]),
    )
    const names = await this.people(interviews.flatMap((interview) => interview.interviewerIds))
    const reader = viewerReader(viewer, 'application_page')
    const recorder = this.recordings?.recorder ?? null
    return Promise.all(
      interviews.map(async (interview) => {
        const recording = recordings.get(interview.id)
        const reading =
          recording?.hasReading && this.recordings
            ? await this.recordings.store.readReading(reader, recording)
            : null
        const canOpen = Boolean(recording && recorder?.canOpen(viewer, recording))
        return {
          id: interview.id,
          stage: opening.stages.find((stage) => stage.key === interview.stage)?.name ?? interview.stage,
          startsAt: interview.startsAt,
          interviewers: interview.interviewerIds.flatMap((id) => {
            const person = names.get(id)
            return person ? [person.name] : []
          }),
          recording: recordingStatusOf(recording, recorder !== null),
          failure: recorderFailureText(recording?.failure ?? null),
          durationSeconds: recording?.durationSeconds ?? null,
          stageKey: interview.stage,
          summary: reading?.summary ?? null,
          signals: reading?.signals ?? [],
          criteria: reading?.criteria ?? [],
          verdict: reading?.verdict ?? null,
          transcript: canOpen && Boolean(recording?.hasTranscript),
          video: canOpen && Boolean(recording?.objectKey),
        }
      }),
    )
  }

  async interviewNotes(viewer: Viewer, applicationId: string) {
    const application = await this.store.getApplication(applicationId)
    const opening = application ? await this.store.getOpening(application.openingId) : undefined
    if (!application || !opening || !(await this.ctx.canSee(viewer, opening))) return null
    const interviews = await this.interviewsOf(viewer, application, opening)
    return {
      openingId: opening.id,
      interviews: interviews
        .filter((interview) => interview.summary !== null)
        .map(({ id, stage, startsAt, signals, criteria, verdict }) => {
          const texts = (strength: boolean) =>
            signals.filter((signal) => (signal.kind === 'strength') === strength).map((signal) => signal.text)
          return {
            id,
            stage,
            at: startsAt,
            met: criteria.filter((criterion) => criterion.evidence === 'shown').length,
            total: criteria.length,
            suggestion: verdict?.suggestion ?? null,
            strengths: texts(true),
            toWatch: texts(false),
          }
        }),
    }
  }

  private get ctx() {
    return this.services.context
  }

  async readingFor(viewer: Viewer, applicationId: string, stage: string, purpose: string) {
    if (!this.recordings) return null
    const recording = (await this.recordings.store.ofApplication(applicationId)).findLast(
      (item) => item.stage === stage && item.hasReading,
    )
    if (!recording) return null
    const reading = await this.recordings.store.readReading(viewerReader(viewer, purpose), recording)
    if (!reading) return null
    return {
      reading,
      startsAt: recording.startsAt,
      durationSeconds: recording.durationSeconds,
      met: reading.criteria.filter((criterion) => criterion.evidence === 'shown').length,
      total: reading.criteria.length,
    }
  }

  private async verdictRows(viewer: Viewer, opening: Opening) {
    if (opening.status !== 'open') return []
    const waits = await this.verdicts(
      viewer,
      opening,
      await this.store.listApplications({ openingId: opening.id, status: 'active' }),
    )
    const insiders = await this.insiderWaits(
      viewer,
      opening,
      await this.store.listApplications({
        openingId: opening.id,
        stage: opening.stages[0]?.key,
        status: 'active',
      }),
    )
    const leader =
      waits.length > 0 || insiders.length > 0 ? await this.ctx.nameOf(opening.hiringManagerId) : ''
    const next = this.ctx.stageAfterScreening(opening)
    const insiderRows = insiders.map((wait) => ({
      id: decisionId(`screening:${wait.application.id}`),
      applicationId: wait.application.id,
      name: wait.application.candidate.name,
      stage: opening.stages[0]?.name ?? 'Triagem',
      next: next.name,
      nextLeader: next.owner === 'leader' ? leader : null,
      suggestion: wait.suggestion,
      reason: wait.reason,
      at: wait.at,
      startsAt: null,
      durationSeconds: null,
      met: null,
      total: null,
      insider: true,
    }))
    const interviewRows = await Promise.all(
      waits.map(async (wait) => {
        const found = await this.readingFor(viewer, wait.application.id, wait.stage.key, 'decide_page')
        return {
          id: decisionId(`verdict:${wait.application.id}:${wait.stage.key}`),
          applicationId: wait.application.id,
          name: wait.application.candidate.name,
          stage: wait.stage.name,
          next: wait.next.name,
          nextLeader: wait.next.owner === 'leader' ? leader : null,
          suggestion: wait.suggestion,
          reason: wait.reason,
          at: wait.at,
          startsAt: found?.startsAt ?? null,
          durationSeconds: found?.durationSeconds ?? null,
          met: found ? found.met : null,
          total: found ? found.total : null,
          insider: false,
        }
      }),
    )
    return [...interviewRows, ...insiderRows]
  }

  private async people(ids: (string | null)[]): Promise<Map<string, PersonRef>> {
    const unique = [...new Set(ids.filter((id): id is string => id !== null))]
    const found = await Promise.all(unique.map((id) => this.core.getPerson(id)))
    return new Map(
      found.flatMap((person) =>
        person ? [[person.id, { id: person.id, name: person.preferredName ?? person.name }] as const] : [],
      ),
    )
  }

  private async cast(opening: Opening) {
    const names = await this.people([opening.hiringManagerId, opening.peoplePartnerId])
    const manager = names.get(opening.hiringManagerId) ?? { id: opening.hiringManagerId, name: 'Gestor' }
    const partner = (opening.peoplePartnerId && names.get(opening.peoplePartnerId)) || manager
    return { manager, partner }
  }

  private actorOf(stage: Stage, manager: PersonRef, partner: PersonRef): StageActor {
    if (stage.owner === 'agent') return { type: 'agent', action: agentActions[stage.key] ?? 'screen' }
    return { type: 'person', person: stage.owner === 'leader' ? manager : partner }
  }

  private passRuleOf(stage: Stage, manager: PersonRef, partner: PersonRef): string {
    if (stage.passRule) return stage.passRule
    if (stage.owner === 'leader') return `${firstName(manager.name)} decide`
    return `${firstName(partner.name)} aprova`
  }

  private canAnswerIntake(viewer: Viewer, opening: Opening): boolean {
    return (
      isPeopleTeam(viewer) ||
      viewer.personId === opening.requestedBy ||
      viewer.personId === opening.hiringManagerId
    )
  }

  private nowOf(
    viewer: Viewer,
    opening: Opening,
    subject: Subject,
    counts: StageCount[],
    pendingFeedback: number,
    prospectsWaiting = 0,
    teamQuestions?: { count: number; applicationId: string },
    verdicts = 0,
  ): { kind: 'waiting_on_you' | 'agent'; summary: string; applicationId?: string } | null {
    if (opening.status === 'intake') {
      const open = opening.intake.questions.length - opening.intake.answers.length
      if (!this.canAnswerIntake(viewer, opening) || open <= 0) return null
      return {
        kind: 'waiting_on_you',
        summary: plural(open, '1 pergunta da IA espera resposta', `${open} perguntas da IA esperam resposta`),
      }
    }
    if (opening.status === 'awaiting_approval') {
      return isPeopleTeam(viewer)
        ? { kind: 'waiting_on_you', summary: 'rascunho espera sua aprovação' }
        : null
    }
    if (opening.status === 'changes_requested') {
      return { kind: 'agent', summary: 'a IA está refazendo o rascunho' }
    }
    if (opening.status !== 'open') return null
    if (isPeopleTeam(viewer) && teamQuestions && teamQuestions.count > 0) {
      return {
        kind: 'waiting_on_you',
        summary: plural(
          teamQuestions.count,
          '1 pergunta de candidato espera resposta',
          `${teamQuestions.count} perguntas de candidatos esperam resposta`,
        ),
        applicationId: teamQuestions.applicationId,
      }
    }
    if (isPeopleTeam(viewer) && pendingFeedback > 0) {
      return {
        kind: 'waiting_on_you',
        summary: plural(
          pendingFeedback,
          '1 devolutiva espera seu ok',
          `${pendingFeedback} devolutivas esperam seu ok`,
        ),
      }
    }
    if (isPeopleTeam(viewer) && prospectsWaiting > 0) {
      return {
        kind: 'waiting_on_you',
        summary: plural(
          prospectsWaiting,
          '1 pessoa achada pela IA espera seu ok',
          `${prospectsWaiting} pessoas achadas pela IA esperam seu ok`,
        ),
      }
    }
    const mine =
      opening.stages
        .filter((stage) => stage.owner !== 'agent' && canAct(viewer, stage.owner, subject))
        .reduce((sum, stage) => sum + activeAt(counts, stage.key), 0) - verdicts
    if (mine > 0) {
      return {
        kind: 'waiting_on_you',
        summary: plural(mine, '1 pessoa espera você', `${mine} pessoas esperam você`),
      }
    }
    const withAgent = opening.stages
      .filter((stage) => stage.owner === 'agent')
      .reduce((sum, stage) => sum + activeAt(counts, stage.key), 0)
    if (withAgent > 0) {
      return {
        kind: 'agent',
        summary: plural(withAgent, 'a IA está com 1 pessoa', `a IA está com ${withAgent} pessoas`),
      }
    }
    return null
  }

  async list(viewer: Viewer, status: ViewStatus) {
    const all = await this.ctx.visibleOpenings(viewer)
    const ids = all.map((opening) => opening.id)
    const selected = all.filter((opening) => viewStatusOf(opening.status) === status)
    const now = this.ctx.now()
    const offset = this.ctx.hours.utcOffsetMinutes * 60_000
    const local = new Date(now.getTime() + offset)
    const monthStart = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1) - offset)
    const [counts, pending, names, applicationsThisMonth, prospectCounts, questions] = await Promise.all([
      this.store.stageCounts(selected.map((opening) => opening.id)),
      this.store.pendingFeedbackCounts(selected.map((opening) => opening.id)),
      this.people(selected.flatMap((opening) => [opening.hiringManagerId, opening.peoplePartnerId])),
      this.store.countApplicationsSince(ids, monthStart),
      this.prospects?.counts(selected.map((opening) => opening.id)) ?? new Map(),
      isPeopleTeam(viewer)
        ? this.store.openTeamQuestionCounts(selected.map((opening) => opening.id))
        : Promise.resolve(new Map<string, { count: number; applicationId: string }>()),
    ])
    const tally = { open: 0, draft: 0, closed: 0 }
    for (const opening of all) tally[viewStatusOf(opening.status)]++
    const openings = await Promise.all(
      selected.map(async (opening) => {
        const stageCounts = counts.get(opening.id) ?? []
        const reached = reachedPerStage(opening, stageCounts)
        const goalIndex = goalStageIndex(opening)
        const subject = await this.ctx.subjectOf(opening, viewer)
        const verdicts = await this.verdictRows(viewer, opening)
        return {
          id: opening.id,
          title: opening.title,
          team: opening.teamName ?? 'Sem área',
          headcount: opening.headcount,
          badge: null,
          manager: names.get(opening.hiringManagerId) ?? { id: opening.hiringManagerId, name: 'Gestor' },
          peoplePartner: (opening.peoplePartnerId && names.get(opening.peoplePartnerId)) || null,
          sourcing: 'inbound' as const,
          funnel: opening.stages.map((stage, index) => ({
            stageId: stage.key,
            name: stage.name,
            count: reached[index] ?? 0,
          })),
          goal: {
            target: opening.headcount * FINALISTS_PER_SEAT,
            reached: reached[goalIndex] ?? 0,
            stageName: opening.stages[goalIndex]?.name ?? '',
          },
          dueDate: null,
          now: this.nowOf(
            viewer,
            opening,
            subject,
            stageCounts,
            pending.get(opening.id) ?? 0,
            prospectCounts.get(opening.id)?.found ?? 0,
            questions.get(opening.id),
            verdicts.length,
          ),
          verdicts,
        }
      }),
    )
    return {
      counts: tally,
      metrics: { averageDaysToOffer: null, applicationsThisMonth, onTime: tally.open },
      openings,
    }
  }

  private decisionsOf(
    viewer: Viewer,
    opening: Opening,
    pendingFeedback: number,
    awaiting: (Application & { candidate: { name: string } })[],
    waitingFeedback: (Application & { candidate: { name: string } })[] = [],
    batch: {
      prospects: Prospect[]
      preview: { to: string; body: string } | null
      linkedInBy?: string | null
    } = {
      prospects: [],
      preview: null,
    },
    followUps: Prospect[] = [],
    samePeople: SamePerson[] = [],
    unbooked: { application: Application & { candidate: { name: string } }; stage: Stage }[] = [],
    verdicts: InterviewVerdictWait[] = [],
    insiders: InsiderWait[] = [],
  ) {
    const insiderOf = new Map(insiders.map((wait) => [wait.application.id, wait]))
    const decisions: {
      id: string
      title: string
      detail: string | null
      people: { name: string }[]
      options: { id: string; label: string; primary: boolean }[]
      preview?: {
        to: string
        body: string
        more: number
        channel: Opening['feedbackChannel']
        kind: 'feedback' | 'outreach'
      }
      brief?: Pick<OpeningDraft, 'summary' | 'workplace' | 'contract'> & { listed: boolean }
    }[] = []
    if (opening.status === 'intake' && this.canAnswerIntake(viewer, opening)) {
      const answered = new Set(opening.intake.answers.map((answer) => answer.questionId))
      for (const question of opening.intake.questions) {
        if (answered.has(question.id) || question.options.length === 0) continue
        decisions.push({
          id: decisionId(`intake:${opening.id}:${question.id}`),
          title: question.question,
          detail: null,
          people: [],
          options: question.options.map((label, index) => ({
            id: String(index),
            label,
            primary: index === 0,
          })),
        })
      }
    }
    if (opening.status === 'awaiting_approval' && opening.draft && isPeopleTeam(viewer)) {
      decisions.push({
        id: decisionId(`approve:${opening.id}`),
        title: `Abrir a vaga ${opening.draft.title}`,
        detail: 'Para pedir ajuste no rascunho, escreva o pedido nesta vaga.',
        people: [],
        options: [{ id: 'approve', label: 'Abrir a vaga', primary: true }],
        brief: {
          summary: opening.draft.summary,
          workplace: opening.draft.workplace,
          contract: opening.draft.contract,
          listed: opening.listed,
        },
      })
    }
    if (opening.status === 'open' && pendingFeedback > 0 && isPeopleTeam(viewer)) {
      decisions.push({
        id: decisionId(`feedback:${opening.id}`),
        title: plural(
          pendingFeedback,
          '1 devolutiva de reprovação espera seu ok',
          `${pendingFeedback} devolutivas de reprovação esperam seu ok`,
        ),
        detail: 'A IA escreveu cada uma com o motivo da saída. Leia e mande uma por vez.',
        people: [],
        preview: previewOf(opening, waitingFeedback),
        options: [
          {
            id: 'review',
            label: plural(pendingFeedback, 'Ler a devolutiva', `Ler as ${pendingFeedback}`),
            primary: true,
          },
        ],
      })
    }
    if (opening.status === 'open' && isPeopleTeam(viewer) && batch.prospects.length > 0) {
      const count = batch.prospects.length
      const past = batch.prospects.filter((prospect) => prospect.foundVia === 'past_candidate').length
      const who =
        past === 0
          ? 'Elas não se inscreveram.'
          : past === count
            ? 'Elas já se candidataram a outra vaga e foram bem. Só recebem a mensagem depois do seu ok.'
            : `${plural(past, '1 delas já se candidatou', `${past} delas já se candidataram`)} a outra vaga; as outras não se inscreveram. Quem já se candidatou só recebe a mensagem depois do seu ok.`
      decisions.push({
        id: decisionId(`sourcing:${opening.id}`),
        title: plural(count, 'Abordar 1 pessoa que a IA achou', `Abordar ${count} pessoas que a IA achou`),
        detail: batch.linkedInBy
          ? `${who} A IA escreveu a mensagem de cada uma. Quem tem e-mail recebe do Gmail de quem abriu a vaga; quem está no LinkedIn recebe um convite pela conta de ${batch.linkedInBy}.`
          : batch.prospects.some((prospect) => !prospect.hasEmail)
            ? `${who} A IA escreveu a mensagem de cada uma. Quem tem e-mail recebe do Gmail de quem abriu a vaga; quem não tem, você aborda pelo perfil com a mensagem pronta.`
            : `${who} A IA escreveu um e-mail para cada uma, com onde achou o contato e o link para não receber mais. Sai do Gmail de quem abriu a vaga.`,
        people: batch.prospects.map((prospect) => ({ name: prospect.name })),
        preview: batch.preview
          ? {
              to: batch.preview.to,
              body: batch.preview.body,
              more: count - 1,
              channel: 'email',
              kind: 'outreach',
            }
          : undefined,
        options: [
          {
            id: 'send',
            label: 'Revisar e mandar',
            primary: true,
          },
        ],
      })
    }
    if (isPeopleTeam(viewer)) {
      for (const same of samePeople) {
        decisions.push({
          id: decisionId(`same-person:${same.applicationId}:${same.prospect.id}`),
          title: `Ver se ${firstName(same.candidateName)} é quem a IA achou`,
          detail: `${same.candidateName} se inscreveu com outro e-mail. A IA tinha achado ${same.prospect.name}, de ${same.prospect.city ?? ''}, em ${same.prospect.foundWhere}. Pode ser a mesma pessoa.`,
          people: [{ name: same.candidateName }],
          options: [
            { id: 'same', label: 'É a mesma pessoa', primary: true },
            { id: 'other', label: 'São pessoas diferentes', primary: false },
          ],
        })
      }
    }
    if (opening.status === 'open' && isPeopleTeam(viewer) && followUps.length > 0) {
      const count = followUps.length
      decisions.push({
        id: decisionId(`follow-up:${opening.id}`),
        title: plural(
          count,
          'Seguir com 1 pessoa abordada pelo perfil',
          `Seguir com ${count} pessoas abordadas pelo perfil`,
        ),
        detail:
          'A Gente abordou estas pessoas pelo perfil e ninguém se inscreveu em uma semana. Mande uma segunda mensagem curta pelo mesmo perfil ou encerre a abordagem.',
        people: followUps.map((prospect) => ({ name: prospect.name })),
        options: [
          { id: 'followed', label: 'Mandei a segunda mensagem', primary: true },
          { id: 'close', label: 'Encerrar', primary: false },
        ],
      })
    }
    if (opening.status === 'open' && isPeopleTeam(viewer)) {
      const next = this.ctx.stageAfterScreening(opening)
      for (const application of awaiting) {
        const insider = insiderOf.get(application.id)
        decisions.push({
          id: decisionId(`screening:${application.id}`),
          title: `Decidir a triagem de ${firstName(application.candidate.name)}`,
          detail: insider
            ? `${insiderLead[insider.suggestion]}: ${insider.reason}`
            : 'A IA não decidiu porque o texto dela citava um atributo protegido. Leia a candidatura e decida pelo que a pessoa sabe fazer.',
          people: [{ name: application.candidate.name }],
          options: [
            {
              id: 'advance',
              label: `Passar para ${next.name}`,
              primary: insider?.suggestion !== 'reject',
            },
            { id: 'reject', label: 'Não seguir', primary: insider?.suggestion === 'reject' },
          ],
        })
      }
    }
    for (const { application, stage } of unbooked) {
      decisions.push({
        id: decisionId(`book:${application.id}:${stage.key}`),
        title: `Marcar ${stage.name} de ${firstName(application.candidate.name)}`,
        detail:
          'A entrevista não está marcada: a IA não achou horário ou o convite foi desmarcado na agenda. Marque no próximo horário livre de quem entrevista.',
        people: [{ name: application.candidate.name }],
        options: [{ id: 'book', label: 'Marcar no próximo horário livre', primary: true }],
      })
    }
    for (const { application, stage, next, suggestion, reason } of verdicts) {
      const first = firstName(application.candidate.name)
      decisions.push({
        id: decisionId(`verdict:${application.id}:${stage.key}`),
        title: `Decidir ${stage.name} de ${first}`,
        detail: `${verdictLead[suggestion]}: ${reason}`,
        people: [{ name: application.candidate.name }],
        options: [
          { id: 'advance', label: `Passar para ${next.name}`, primary: suggestion !== 'reject' },
          { id: 'reject', label: 'Reprovar', primary: suggestion === 'reject' },
        ],
      })
    }
    return decisions
  }

  private async verdicts(
    viewer: Viewer,
    opening: Opening,
    applications: (Application & { candidate: { name: string } })[],
  ): Promise<InterviewVerdictWait[]> {
    if (opening.status !== 'open') return []
    const subject = await this.ctx.subjectOf(opening, viewer)
    return waitingVerdicts(this.store, opening, applications, (stage) => canAct(viewer, stage.owner, subject))
  }

  private async unbooked(
    viewer: Viewer,
    opening: Opening,
    applications: (Application & { candidate: { name: string } })[],
  ) {
    if (opening.status !== 'open') return []
    const subject = await this.ctx.subjectOf(opening, viewer)
    const waiting: { application: Application & { candidate: { name: string } }; stage: Stage }[] = []
    for (const application of applications) {
      if (application.status !== 'active') continue
      const stage = opening.stages.find((s) => s.key === application.stage)
      if (!stage?.schedulesInterview || stage.owner === 'agent' || !canAct(viewer, stage.owner, subject))
        continue
      const interviews = await this.store.listInterviews(application.id)
      if (interviews.some((interview) => interview.stage === stage.key && interview.status === 'scheduled'))
        continue
      waiting.push({ application, stage })
    }
    return waiting
  }

  async detail(viewer: Viewer, id: string) {
    const opening = await this.ctx.requireOpening(viewer, id)
    const [{ manager, partner }, counts, pending, sent, applications, events, prospects] = await Promise.all([
      this.cast(opening),
      this.store.stageCounts([id]),
      this.store.pendingFeedbackCounts([id]),
      this.store.sentFeedbackCounts([id]),
      this.store.listApplications({ openingId: id }),
      this.store.listOpeningEvents(id, { byAgent: true, limit: 40 }),
      this.prospects?.list({ openingId: id }) ?? Promise.resolve([] as Prospect[]),
    ])
    const batch = await this.batchOf(viewer, opening, prospects)
    const samePeople = isPeopleTeam(viewer) ? await this.samePeople(opening, applications, prospects) : []
    const requests = await this.requestViews(
      (await this.services.requests.list(id)).slice(-REQUESTS_SHOWN).reverse(),
    )
    const stageCounts = counts.get(id) ?? []
    const reached = reachedPerStage(opening, stageCounts)
    const goalIndex = goalStageIndex(opening)
    const pendingFeedback = pending.get(id) ?? 0
    const byId = new Map(applications.map((application) => [application.id, application]))
    const finalists = applications.filter(
      (application) =>
        (application.status === 'active' || application.status === 'hired') &&
        positionOf(opening, application.stage, application.status) >= goalIndex,
    )
    return {
      id: opening.id,
      title: opening.title,
      team: opening.teamName ?? 'Sem área',
      status: viewStatusOf(opening.status),
      manager,
      pay: opening.draft?.pay ?? null,
      openedAt: new Date(opening.publishedAt ?? opening.createdAt).toISOString(),
      publicSlug: opening.status === 'open' ? opening.slug : null,
      goal: {
        target: opening.headcount * FINALISTS_PER_SEAT,
        reached: reached[goalIndex] ?? 0,
        stageName: opening.stages[goalIndex]?.name ?? '',
        dueDate: null,
        owner: manager,
        candidates: finalists.map((application) => ({
          applicationId: application.id,
          name: application.candidate.name,
        })),
      },
      stages: opening.stages.map((stage) => {
        const active = activeAt(stageCounts, stage.key)
        return {
          id: stage.key,
          name: stage.name,
          count: inStage(stageCounts, stage.key),
          actor: this.actorOf(stage, manager, partner),
          now: { highlight: active > 0 ? `${active} agora` : null, detail: null, active },
          passRule: this.passRuleOf(stage, manager, partner),
        }
      }),
      exits: {
        total: totalWith(stageCounts, 'rejected'),
        withFeedback: sent.get(id) ?? 0,
        feedbackWaiting: pendingFeedback,
      },
      decisions: this.decisionsOf(
        viewer,
        opening,
        pendingFeedback,
        applications.filter((application) => awaitsScreening(opening, application)),
        applications.filter(
          (application) =>
            application.feedbackStatus === 'pending' &&
            application.feedbackDueAt === null &&
            application.feedbackClaimedAt === null,
        ),
        batch,
        this.sourcing && isPeopleTeam(viewer) ? this.sourcing.followUpDue(prospects) : [],
        samePeople,
        await this.unbooked(viewer, opening, applications),
        await this.verdicts(viewer, opening, applications),
        await this.insiderWaits(viewer, opening, applications),
      ),
      activity: [...sourcingActivity(opening.id, prospects, this.ctx.hours.utcOffsetMinutes), ...events]
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
        .filter((event) => event.type !== 'applied')
        .map((event) => {
          const application = byId.get(event.applicationId)
          const cut = event.summary.length >= SUMMARY_MAX && !event.summary.endsWith('…')
          const summary = cut ? shorten(`${event.summary}…`, SUMMARY_MAX) : event.summary
          const clipped = summary.endsWith('…')
          return {
            id: event.id,
            kind: activityKind(event),
            summary: application ? `${firstName(application.candidate.name)}: ${summary}` : summary,
            applicationId: application ? application.id : null,
            clipped,
            at: event.occurredAt,
            undoable: application !== undefined && isPeopleTeam(viewer) && isUndoable(event, application),
          }
        }),
      requests,
    }
  }

  async setup(viewer: Viewer, id: string) {
    const opening = await this.ctx.requireOpening(viewer, id)
    const [standard, { manager, partner }, screeningLessons, conversationLessons, guidance] =
      await Promise.all([
        this.ctx.standardApproval(),
        this.cast(opening),
        this.ctx.lessons(opening, 'screening'),
        this.ctx.lessons(opening, 'conversation'),
        this.store.guidance(['company', `opening:${opening.id}`]),
      ])
    const approval = approvalOf(opening, standard)
    const { draft } = opening
    const notes = (lessons: string[]) =>
      lessons.map((lesson) => ({ kind: 'note' as const, label: clip(lesson, 120) }))
    const usesOf = (stage: Stage) => {
      if (stage.key === 'screening')
        return [
          { kind: 'profile' as const, label: 'Perfil da vaga' },
          ...(guidance.size > 0
            ? [{ kind: 'note' as const, label: 'Orientação de diversidade do time de Gente' }]
            : []),
          ...notes(screeningLessons),
        ]
      if (stage.key === 'assessment' && draft) {
        return [
          { kind: 'assessment' as const, label: clip(draft.assessment.case, 80) },
          { kind: 'note' as const, label: `${draft.assessment.timeLimitMinutes} min` },
        ]
      }
      if (stage.trial === 'sales_call')
        return [{ kind: 'call' as const, label: 'Ligação com cliente simulado por IA' }]
      if (stage.trial === 'coding')
        return [{ kind: 'assessment' as const, label: 'Problema de código com agentes de IA' }]
      if (stage.key === 'conversation') return notes(conversationLessons)
      if (stage.schedulesInterview) return [{ kind: 'note' as const, label: 'IA marca na agenda' }]
      return []
    }
    return {
      openingId: opening.id,
      title: opening.title,
      template: recruitingTemplate.name,
      draftChanges: null,
      feedbackChannel: opening.feedbackChannel,
      listed: opening.listed,
      messageApproval: { now: approval, standard },
      questions: opening.applicationQuestions,
      writingAssessmentId: opening.writingAssessmentId,
      stages: opening.stages.map((stage) => {
        const rule = this.passRuleOf(stage, manager, partner)
        return {
          id: stage.key,
          name: stage.name,
          detail: null,
          actor: this.actorOf(stage, manager, partner),
          uses: usesOf(stage),
          passRule: { current: rule, options: [rule] },
        }
      }),
      approvals: recruitingTemplate.approvalPoints
        .filter((point) => point.key !== 'send_feedback' || approval.feedback)
        .map((point) => ({
          id: point.key,
          kind: approvalKinds[point.key] ?? ('other' as const),
          label: point.name,
        })),
      profile: {
        skills: draft?.profile.mustHave ?? [],
        pay: draft?.pay ?? null,
        workplace: {
          mode: draft?.workplace.mode ?? 'onsite',
          city: draft?.workplace.city ?? null,
          days: draft?.workplace.onsiteDays
            ? plural(
                draft.workplace.onsiteDays,
                '1 dia no escritório',
                `${draft.workplace.onsiteDays} dias no escritório`,
              )
            : null,
        },
      },
      test: null,
      changes: [],
    }
  }

  async application(viewer: Viewer, id: string) {
    const { application, opening, candidate } = await this.ctx.requireApplication(viewer, id)
    const reader = viewerReader(viewer, 'application_page')
    const [{ partner }, subject, messages, interviews, content, trials, facts, recorded, events] =
      await Promise.all([
        this.cast(opening),
        this.ctx.subjectOf(opening, viewer),
        this.store.listMessages(reader, id),
        this.store.listInterviews(id),
        this.store.readApplicationContent(reader, id, [
          'assessmentAnswer',
          'linkedinUrl',
          'answers',
          'referredBy',
        ]),
        this.store.listTrials(id),
        this.store.applicationFormFacts(id),
        this.interviewsOf(viewer, application, opening),
        this.store.listEvents(id),
      ])
    const questionText = new Map(opening.applicationQuestions.map((question) => [question.id, question.text]))
    const writers = await this.people(messages.map((message) => message.sentBy))
    const trialOf = (stage: string) => trials.find((trial) => trial.stage === stage)
    const scheduled = interviews.filter((interview) => interview.status === 'scheduled')
    const interviewers = await this.people(scheduled.flatMap((interview) => interview.interviewerIds))
    const index = positionOf(opening, application.stage, application.status)
    const current = opening.stages[index] as Stage
    const interviewAt = (stage: string) => scheduled.find((interview) => interview.stage === stage)
    const stepStatus = (position: number) => {
      if (application.status === 'hired' || position < index) return 'done' as const
      if (position > index) return 'pending' as const
      return application.status === 'active' ? ('current' as const) : ('failed' as const)
    }
    const scored = (stage: Stage) => !stage.trial && stage.minScore !== null && application.score !== null
    const steps = opening.stages.map((stage, position) => {
      const reached = stepStatus(position)
      const status = reached === 'pending' && scored(stage) ? ('done' as const) : reached
      const interview = stage.schedulesInterview ? interviewAt(stage.key) : undefined
      const interviewer = interview?.interviewerIds[0]
        ? interviewers.get(interview.interviewerIds[0])
        : undefined
      let result: string | null = null
      if (stage.key === 'screening' && status === 'done')
        result = sourceLabels[application.source] ?? application.source
      if (stage.key === 'screening' && status === 'failed') result = 'fora do perfil'
      const trial = stage.trial ? trialOf(stage.key) : undefined
      if (stage.trial) {
        if (trial) result = trial.score !== null ? decimal(trial.score) : trialStatusLabels[trial.status]
      } else if (stage.minScore !== null && application.score !== null && status !== 'pending') {
        result = decimal(application.score)
      }
      if (interviewer) result = firstName(interviewer.name)
      return {
        stageId: stage.key,
        name: stage.name,
        status,
        result,
        detail: interview ? formatLocal(interview.startsAt, this.ctx.hours) : null,
      }
    })
    const upcoming = interviewAt(current.key)
    const upcomingWith = upcoming?.interviewerIds[0]
      ? interviewers.get(upcoming.interviewerIds[0])
      : undefined
    const { screening } = application
    const lastRead = recorded.findLast((interview) => interview.summary !== null)
    const allowed: ('approve_for_offer' | 'reject_with_feedback')[] = []
    if (application.status === 'active') {
      if (current.owner === 'leader' && canAct(viewer, 'leader', subject)) allowed.push('approve_for_offer')
      const owner: StepOwner = current.owner === 'agent' ? 'people_team' : current.owner
      if (canAct(viewer, owner, subject)) allowed.push('reject_with_feedback')
    }
    const assessmentStage = opening.stages.find((stage) => stage.minScore !== null && !stage.trial)
    const stageName = (key: string) => opening.stages.find((stage) => stage.key === key)?.name ?? key
    const undo = isPeopleTeam(viewer) ? events.findLast((event) => isUndoable(event, application)) : undefined
    const byAgent = application.status === 'rejected' && application.rejectedBy === null
    const reopenStage = undo
      ? undo.type === 'screened'
        ? stageAfterScreening(opening)
        : opening.stages.find((stage) => stage.key === application.rejectedStage)
      : undefined
    const closedBy =
      application.status === 'rejected' ? null : events.findLast((event) => event.type === application.status)
    const closure =
      application.status === 'active'
        ? null
        : {
            status: application.status,
            stage: application.rejectedStage ? stageName(application.rejectedStage) : null,
            at: application.rejectedAt ?? closedBy?.occurredAt ?? application.updatedAt,
            cause: closureCause(application, byAgent, assessmentStage),
            score: application.score,
            minScore: assessmentStage?.minScore ?? null,
            reason: application.rejectionReason,
            byAgent,
            feedback: application.feedbackStatus,
            feedbackAt: events.findLast((event) => event.type === 'feedback_sent')?.occurredAt ?? null,
            undoId: undo?.id ?? null,
            aiWritesOnReopen: reopenStage?.owner === 'agent' && !application.takenOverBy,
          }
    const graded = trials.filter((trial) => trial.status === 'done' && trial.score !== null)
    const actors = await this.people(events.map((event) => event.actorId))
    const timeline = timelineOf({
      opening,
      application,
      events,
      messages,
      trials,
      interviews: recorded,
      actors: new Map([...actors].map(([key, person]) => [key, person.name])),
      offsetMinutes: this.ctx.hours.utcOffsetMinutes,
      now: this.ctx.now(),
    })
    const [verdict] = await waitingVerdicts(this.store, opening, [application], (stage) =>
      canAct(viewer, stage.owner, subject),
    )
    const leader = await this.ctx.nameOf(opening.hiringManagerId)
    const [insider] = verdict
      ? []
      : await this.insiderWaits(viewer, opening, [{ ...application, candidate: { name: candidate.name } }])
    const afterScreening = this.ctx.stageAfterScreening(opening)
    const stageDecision = insider
      ? {
          id: decisionId(`screening:${application.id}`),
          stage: opening.stages[0]?.name ?? 'Triagem',
          next: afterScreening.name,
          nextLeader: afterScreening.owner === 'leader' ? leader : null,
          suggestion: insider.suggestion,
          reason: insider.reason,
          at: insider.at,
          insider: true,
        }
      : verdict
        ? {
            id: decisionId(`verdict:${application.id}:${verdict.stage.key}`),
            stage: verdict.stage.name,
            next: verdict.next.name,
            nextLeader: verdict.next.owner === 'leader' ? leader : null,
            suggestion: verdict.suggestion,
            reason: verdict.reason,
            at: verdict.at,
          }
        : null
    return {
      id: application.id,
      opening: {
        id: opening.id,
        title: opening.title,
        leader: { id: opening.hiringManagerId, name: leader },
      },
      candidate: { name: candidate.name, headline: null, city: candidate.city },
      form: {
        linkedinUrl: content?.linkedinUrl ?? null,
        resumeUrl: facts.hasResumeFile ? `/api/recruiting/applications/${application.id}/resume` : null,
        heardFrom: facts.heardFrom,
        referredBy: content?.referredBy ?? null,
        answers: answersOf(content?.answers ?? null).map((answer) => ({
          question: questionText.get(answer.questionId) ?? answer.questionId,
          answer: answer.answer,
        })),
      },
      steps,
      brief: screening
        ? {
            context:
              upcoming && upcomingWith
                ? `Para a conversa de ${formatLocal(upcoming.startsAt, this.ctx.hours)} com ${firstName(upcomingWith.name)}`
                : awaitsScreening(opening, application)
                  ? 'A IA não decidiu esta triagem. O time de Gente decide.'
                  : 'Da triagem da IA',
            headline: screening.summary,
            facts: [
              ...(application.score !== null
                ? [{ label: 'Nota na prova', value: decimal(application.score) }]
                : []),
              ...graded.map((trial) => ({
                label: `Nota na ${stageName(trial.stage)}`,
                value: decimal(trial.score as number),
              })),
              ...(candidate.city ? [{ label: 'Cidade', value: candidate.city }] : []),
            ],
            questions: screening.suggestedQuestions.map((text) => ({ text, why: null })),
            interview: lastRead?.summary ? { stage: lastRead.stage, summary: lastRead.summary } : null,
          }
        : null,
      evidence: {
        calls: graded
          .filter((trial) => trial.kind === 'sales_call')
          .map((trial) => ({
            id: trial.id,
            scenario: stageName(trial.stage),
            score: trial.score,
            durationSeconds: trial.result?.durationSeconds ?? 0,
            recordingUrl: null,
            checks: trial.result?.checks ?? [],
            criteria: trial.result?.criteria ?? [],
          })),
        assessment: content?.assessmentAnswer
          ? {
              name: assessmentStage?.name ?? 'Prova',
              score: application.score,
              durationMinutes: null,
              answer: content.assessmentAnswer,
              conversation: [],
            }
          : null,
        messages: messages.map((message) => ({
          id: message.id,
          channel: message.channel,
          from:
            message.direction === 'inbound'
              ? ('candidate' as const)
              : message.sentBy
                ? ('person' as const)
                : ('agent' as const),
          onBehalfOf:
            message.direction === 'inbound'
              ? null
              : message.sentBy
                ? (writers.get(message.sentBy)?.name ?? null)
                : partner.name,
          text: message.body,
          at: message.sentAt,
        })),
        groupSession: null,
        interviews: recorded,
      },
      allowedActions: allowed,
      closure,
      contactOffer: isPeopleTeam(viewer)
        ? await this.store.contactOffer(viewerReader(viewer, 'contact_offer'), id)
        : null,
      teamQuestions: isPeopleTeam(viewer) ? teamQuestionsOf(events) : [],
      timeline,
      stageDecision,
      waitingReply: await this.services.conversation.waitingReply(viewer, {
        application,
        opening,
        candidate,
      }),
    }
  }

  private async samePeople(
    opening: Opening,
    applications: (Application & { candidate: { name: string } })[],
    prospects: Prospect[],
  ): Promise<SamePerson[]> {
    if (!this.sourcing) return []
    const events = await this.store.listOpeningEvents(opening.id, {
      types: ['maybe_sourced', 'not_sourced'],
      limit: 200,
    })
    const refused = new Set(
      events
        .filter((event) => event.type === 'not_sourced')
        .map((event) => `${event.applicationId}:${String(event.data.prospectId)}`),
    )
    const byId = new Map(prospects.map((prospect) => [prospect.id, prospect]))
    const named = new Map(applications.map((application) => [application.id, application]))
    const result: SamePerson[] = []
    for (const event of events) {
      if (event.type !== 'maybe_sourced') continue
      const prospect = byId.get(String(event.data.prospectId))
      const application = named.get(event.applicationId)
      if (!prospect || !application || prospect.status === 'applied' || prospect.status === 'discarded')
        continue
      if (refused.has(`${event.applicationId}:${prospect.id}`)) continue
      if (result.some((same) => same.applicationId === application.id && same.prospect.id === prospect.id))
        continue
      result.push({ applicationId: application.id, candidateName: application.candidate.name, prospect })
    }
    return result
  }

  private async batchOf(viewer: Viewer, opening: Opening, prospects: Prospect[]) {
    const waiting = prospects.filter((prospect) => prospect.status === 'found')
    if (!this.sourcing || waiting.length === 0 || !isPeopleTeam(viewer) || opening.status !== 'open') {
      return { prospects: [], preview: null }
    }
    const first = waiting.find((prospect) => prospect.hasEmail) ?? (waiting[0] as Prospect)
    const text = (await this.sourcing.previews([first], viewerReader(viewer, 'outreach_review'))).get(
      first.id,
    )
    const message = text ? await this.sourcing.compose(opening, first, text) : null
    const sender = await this.sourcing.linkedInSender(opening)
    return {
      prospects: waiting,
      preview: message ? { to: first.name, body: `${message.subject}\n\n${message.body}` } : null,
      linkedInBy: sender ? firstName(await this.ctx.nameOf(sender.personId)) : null,
    }
  }

  async decide(viewer: Viewer, id: string, optionId: string): Promise<void> {
    for (const opening of await this.ctx.visibleOpenings(viewer)) {
      if (this.sourcing && isPeopleTeam(viewer)) {
        const [applications, prospects] = await Promise.all([
          this.store.listApplications({ openingId: opening.id }),
          this.prospects?.list({ openingId: opening.id }) ?? Promise.resolve([] as Prospect[]),
        ])
        for (const same of await this.samePeople(opening, applications, prospects)) {
          if (decisionId(`same-person:${same.applicationId}:${same.prospect.id}`) !== id) continue
          if (optionId !== 'same' && optionId !== 'other') {
            throw new RecruitingError('invalid_input', 'unknown option')
          }
          await this.sourcing.confirmSame(viewer, same.applicationId, same.prospect.id, optionId === 'same')
          return
        }
      }
      if (this.sourcing && decisionId(`follow-up:${opening.id}`) === id) {
        if (optionId !== 'followed' && optionId !== 'close') {
          throw new RecruitingError('invalid_input', 'unknown option')
        }
        await this.sourcing.followedUp(viewer, opening.id, optionId === 'close')
        return
      }
      if (this.sourcing && decisionId(`sourcing:${opening.id}`) === id) {
        if (optionId !== 'send') throw new RecruitingError('invalid_input', 'unknown option')
        const waiting = (await this.prospects?.list({ openingId: opening.id, statuses: ['found'] })) ?? []
        await this.sourcing.approve(
          viewer,
          opening.id,
          waiting.map((prospect) => prospect.id),
        )
        return
      }
      if (opening.status === 'intake') {
        const question = opening.intake.questions.find(
          (q) => decisionId(`intake:${opening.id}:${q.id}`) === id,
        )
        if (question) {
          const answer = question.options[Number(optionId)]
          if (!/^\d+$/.test(optionId) || answer === undefined) {
            throw new RecruitingError('invalid_input', 'unknown option')
          }
          await this.services.openings.answerIntake(viewer, opening.id, [{ questionId: question.id, answer }])
          return
        }
      }
      if (decisionId(`approve:${opening.id}`) === id) {
        if (optionId !== 'approve') throw new RecruitingError('invalid_input', 'unknown option')
        await this.services.openings.decideOpening(viewer, opening.id, { decision: 'approve' })
        return
      }
      if (decisionId(`feedback:${opening.id}`) === id) {
        throw new RecruitingError('invalid_input', 'each feedback is sent from its own page')
      }
      if (opening.status === 'open') {
        const booking = (
          await this.unbooked(
            viewer,
            opening,
            await this.store.listApplications({ openingId: opening.id, status: 'active' }),
          )
        ).find(({ application, stage }) => decisionId(`book:${application.id}:${stage.key}`) === id)
        if (booking) {
          if (optionId !== 'book') throw new RecruitingError('invalid_input', 'unknown option')
          await this.services.conversation.schedule(viewer, booking.application.id)
          return
        }
        const verdict = (
          await this.verdicts(
            viewer,
            opening,
            await this.store.listApplications({ openingId: opening.id, status: 'active' }),
          )
        ).find(({ application, stage }) => decisionId(`verdict:${application.id}:${stage.key}`) === id)
        if (verdict) {
          if (optionId === 'advance' && verdict.stage.owner === 'leader' && verdict.next.key === 'offer') {
            await this.services.funnel.approveForOffer(viewer, verdict.application.id)
          } else if (optionId === 'advance') {
            await this.services.funnel.move(viewer, verdict.application.id, verdict.next.key)
          } else if (optionId === 'reject') {
            await this.services.funnel.reject(viewer, verdict.application.id, {})
          } else {
            throw new RecruitingError('invalid_input', 'unknown option')
          }
          return
        }
      }
      if (opening.status === 'open' && isPeopleTeam(viewer)) {
        const awaiting = await this.store.listApplications({
          openingId: opening.id,
          stage: opening.stages[0]?.key,
          status: 'active',
        })
        const application = awaiting.find(
          (candidate) =>
            awaitsScreening(opening, candidate) && decisionId(`screening:${candidate.id}`) === id,
        )
        if (application) {
          if (optionId === 'advance') {
            await this.services.funnel.move(viewer, application.id, this.ctx.stageAfterScreening(opening).key)
          } else if (optionId === 'reject') {
            await this.services.funnel.reject(viewer, application.id, {})
          } else {
            throw new RecruitingError('invalid_input', 'unknown option')
          }
          return
        }
      }
    }
    throw new RecruitingError('not_found', 'decision not found')
  }

  async ask(viewer: Viewer, openingId: string, text: string) {
    const opening = await this.ctx.requireOpening(viewer, openingId)
    if (opening.status === 'awaiting_approval' || opening.status === 'changes_requested') {
      await this.services.openings.decideOpening(viewer, openingId, {
        decision: 'request_changes',
        reason: text,
      })
      return null
    }
    if (opening.status !== 'open') throw new RecruitingError('invalid_state', 'the opening is not running')
    const request = await this.services.requests.submit(viewer, opening, text)
    return (await this.requestViews([request]))[0] ?? null
  }

  async retryRequest(viewer: Viewer, openingId: string, requestId: string) {
    const request = await this.services.requests.retry(viewer, openingId, requestId)
    return (await this.requestViews([request]))[0] ?? null
  }

  private async requestViews(requests: readonly OpeningRequest[]) {
    const names = await this.people(requests.map((request) => request.authorId))
    return requests.map((request) => ({
      id: request.id,
      text: request.text,
      author: request.authorId ? (names.get(request.authorId) ?? null) : null,
      at: request.at,
      status: request.status,
      answer: request.answer,
      answeredAt: request.answeredAt,
    }))
  }
}
