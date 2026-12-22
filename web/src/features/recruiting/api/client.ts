import { z } from 'zod'
import { readEvents } from '../../../api/event-stream.js'
import { ApiError, fetchJson } from '../../../api/fetch-json.js'
import { type ViewScope, withScope } from '../../../app/team-scope.js'
import type { BrowserState } from '../live-browser.js'
import {
  type Application,
  type ApplicationQuestion,
  type ApprovalDelivery,
  type ApprovalDeliveryView,
  type AssessmentRow,
  applicationCardsSchema,
  applicationSchema,
  approvalDeliverySavedSchema,
  approvalDeliveryViewSchema,
  askedSchema,
  assessmentsListSchema,
  type BroughtSetup,
  broughtSetupResultSchema,
  type CallBoardRow,
  type CallExerciseEntry,
  type CallExerciseInput,
  type CallLink,
  type CallPlan,
  type CandidateAnswers,
  type Challenge,
  type ChallengeImport,
  type ChallengeImportErrorCode,
  type ChallengeInput,
  type ChallengeSettings,
  type CodingActivityEntry,
  type CodingBoard,
  type CodingDecision,
  type CodingDecisionResult,
  type CodingDefense,
  type CodingEnvironment,
  type CodingInvitable,
  type CodingInviteResult,
  type CodingNotice,
  type CodingPlan,
  type CodingReviewInput,
  type CodingReviews,
  type CodingTrialReport,
  type CompanyGuidance,
  type ContactDecision,
  type ConversationHold,
  type Conversations,
  callBoardSchema,
  callExerciseCreatedSchema,
  callExercisesSchema,
  callLinkSchema,
  callLinkSentSchema,
  callPlanSavedSchema,
  callPlansSchema,
  candidateAnswersSchema,
  challengeCreatedSchema,
  challengeImportErrorSchema,
  challengeImportSchema,
  challengeResultSchema,
  challengesListSchema,
  codingActivitySchema,
  codingAttemptsSchema,
  codingBoardSchema,
  codingDecisionResultSchema,
  codingDefenseResultSchema,
  codingEnvironmentSchema,
  codingInvitablesSchema,
  codingInviteResultsSchema,
  codingNoticeSchema,
  codingNoticeSentSchema,
  codingPlanResultSchema,
  codingReviewsSchema,
  codingSpendSchema,
  companyGuidanceSchema,
  conversationHoldSchema,
  conversationsSchema,
  type FeedbackChannel,
  type FullChallenge,
  fullChallengeResultSchema,
  heldFeedbackSchema,
  type Insider,
  type InternalMatches,
  insiderResponseSchema,
  internalMatchesSchema,
  interviewTranscriptSchema,
  type LeaderOpening,
  type LeaderOpenings,
  type LinkedInConnection,
  type LiveAgent,
  type LiveAttempt,
  type LiveSession,
  leaderOpeningSchema,
  leaderOpeningsSchema,
  linkedInConnectionSchema,
  linkedInLinkSchema,
  liveAgentsSchema,
  liveAttemptResultSchema,
  liveAttemptsSchema,
  liveChangesSchema,
  liveSessionSchema,
  type Mailbox,
  type MessageApproval,
  type MessageKind,
  mailboxDisconnectSchema,
  mailboxSchema,
  messageApprovalSavedSchema,
  type NewTrial,
  type OpeningCallPlan,
  type OpeningDetail,
  type OpeningDraft,
  type OpeningGuidance,
  type OpeningPerson,
  type OpeningRequest,
  type OpeningSetup,
  type OpeningSources,
  type OpeningStatus,
  type OpeningsList,
  type OpeningText,
  type OpeningTextDetail,
  type OutreachDraft,
  openingDetailSchema,
  openingDraftSchema,
  openingGuidanceSchema,
  openingPeopleSchema,
  openingSetupSchema,
  openingSourcesSchema,
  openingsListSchema,
  openingTextDetailSchema,
  type PrepKit,
  type Prospect,
  poolProposedSchema,
  prepKitResultSchema,
  prospectFoundSchema,
  prospectsApprovedSchema,
  prospectsSchema,
  prospectUpdatedSchema,
  type RecentPlan,
  type RejectionsReview,
  type RequestedOpening,
  recentPlansSchema,
  rejectionsReviewSchema,
  remarkSavedSchema,
  requestedOpeningSchema,
  type Scenario,
  type ScenarioInput,
  type SendRoom,
  scenarioCreatedSchema,
  scenariosListSchema,
  sendRoomSchema,
  type TalentPool,
  type TeamAverages,
  type TranscriptLine,
  type TrialCalls,
  type TrialExercise,
  type TrialKind,
  talentPoolSchema,
  teamAveragesSchema,
  trialCallsSchema,
  trialExerciseSchema,
  type WaitingFeedback,
  type WatchedDoc,
  type WatchedFile,
  type WritingAssessment,
  type WritingAssessmentInput,
  waitingFeedbackSchema,
  watchedDocSchema,
  watchedFilesSchema,
  writingAssessmentSchema,
  writingAssessmentsListSchema,
} from './schemas.js'

export const interviewRecordingPath = (interviewId: string) =>
  `/api/recruiting/interviews/${encodeURIComponent(interviewId)}/recording`

export type IntakeAnswer = { questionId: string; answer: string }

export const draftFields = [
  'title',
  'teamName',
  'headcount',
  'workplace',
  'contract',
  'pay',
  'summary',
] as const
export type DraftField = (typeof draftFields)[number]
export type DraftPiece = { [Field in DraftField]: { field: Field; value: OpeningDraft[Field] } }[DraftField]
export type DraftListener = (piece: DraftPiece) => void

export function draftPieceOf(data: unknown): DraftPiece | null {
  const parsed = z.object({ field: z.enum(draftFields), value: z.unknown() }).safeParse(data)
  if (!parsed.success) return null
  const value = openingDraftSchema.shape[parsed.data.field].safeParse(parsed.data.value)
  return value.success ? ({ field: parsed.data.field, value: value.data } as DraftPiece) : null
}

export const leaderSchema = z.object({ id: z.uuid(), name: z.string().min(1), teams: z.array(z.string()) })
export type Leader = z.infer<typeof leaderSchema>
const leadersSchema = z.object({ leaders: z.array(leaderSchema) })

export type RecruitingClient = {
  listOpenings(status: OpeningStatus): Promise<OpeningsList>
  requestOpening(text: string, onDraft?: DraftListener): Promise<RequestedOpening>
  answerIntake(openingId: string, answers: IntakeAnswer[], onDraft?: DraftListener): Promise<RequestedOpening>
  getRequestedOpening(openingId: string, scope?: ViewScope): Promise<RequestedOpening>
  getOpening(openingId: string): Promise<OpeningDetail>
  getOpeningSetup(openingId: string): Promise<OpeningSetup>
  listLeaders(): Promise<Leader[]>
  changeManager(openingId: string, managerId: string): Promise<OpeningDetail>
  getOpeningText(openingId: string): Promise<OpeningTextDetail>
  saveOpeningText(openingId: string, text: OpeningText): Promise<OpeningTextDetail>
  getOpeningSources(openingId: string): Promise<OpeningSources>
  decide(decisionId: string, optionId: string): Promise<void>
  undoActivity(activityId: string): Promise<void>
  settleContact(applicationId: string, decision: ContactDecision): Promise<void>
  askAgent(openingId: string, text: string): Promise<OpeningRequest | null>
  retryRequest(openingId: string, requestId: string): Promise<OpeningRequest | null>
  getApplication(applicationId: string, scope?: ViewScope): Promise<Application>
  getApplicationInsider(applicationId: string): Promise<Insider | null>
  markApplicationInsider(applicationId: string, personId: string): Promise<Insider | null>
  listConversations(options?: { summary?: boolean }): Promise<Conversations>
  listMine(): Promise<LeaderOpenings>
  getMine(openingId: string): Promise<LeaderOpening>
  getInterviewTranscript(interviewId: string): Promise<TranscriptLine[]>
  askAboutApplication(applicationId: string, text: string): Promise<void>
  answerTeamQuestion(applicationId: string, questionId: string, answer: string): Promise<void>
  approveForOffer(applicationId: string): Promise<void>
  rejectWithFeedback(applicationId: string): Promise<void>
  getConversationHold(openingId: string, applicationId: string): Promise<ConversationHold>
  takeOverConversation(applicationId: string): Promise<ConversationHold>
  handBackConversation(applicationId: string): Promise<ConversationHold>
  writeToCandidate(applicationId: string, text: string): Promise<void>
  listAssessments(): Promise<AssessmentRow[]>
  setPassRule(openingId: string, stageId: string, rule: string): Promise<OpeningSetup>
  testOpeningSetup(openingId: string, sample: number): Promise<OpeningSetup>
  publishOpeningSetup(openingId: string): Promise<OpeningSetup>
  setFeedbackChannel(openingId: string, channel: FeedbackChannel): Promise<OpeningSetup>
  setListing(openingId: string, listed: boolean): Promise<OpeningSetup>
  setMessageApproval(openingId: string, kind: MessageKind, required: boolean | null): Promise<OpeningSetup>
  getStandardApproval(): Promise<MessageApproval>
  setStandardApproval(approval: MessageApproval): Promise<MessageApproval>
  getWaitingFeedback(openingId: string): Promise<WaitingFeedback>
  sendFeedback(applicationId: string, text: string): Promise<void>
  holdFeedback(applicationId: string): Promise<string | null>
  keepCandidate(applicationId: string): Promise<void>
  approveReply(applicationId: string, draftId: string, text: string): Promise<void>
  discardReply(applicationId: string, draftId: string): Promise<void>
  setQuestions(openingId: string, questions: ApplicationQuestion[]): Promise<OpeningSetup>
  listProspects(openingId: string): Promise<Prospect[]>
  sendRoom(openingId: string): Promise<SendRoom>
  searchProspects(openingId: string): Promise<number>
  discardProspect(prospectId: string): Promise<void>
  editOutreach(prospectId: string, draft: OutreachDraft): Promise<Prospect>
  approveProspects(openingId: string, prospectIds: string[]): Promise<number>
  markContacted(prospectId: string): Promise<Prospect>
  listInternalMatches(openingId: string): Promise<InternalMatches>
  checkInternalMatches(openingId: string): Promise<InternalMatches>
  editInternalMatch(
    matchId: string,
    changes: { message?: string; leaderNote?: string },
  ): Promise<InternalMatches>
  inviteInternalMatch(
    matchId: string,
    input: { message: string; leaderNote: string | null },
  ): Promise<InternalMatches>
  dismissInternalMatch(matchId: string): Promise<InternalMatches>
  restoreInternalMatch(matchId: string): Promise<InternalMatches>
  getTalentPool(query?: string): Promise<TalentPool>
  proposeFromPool(applicationId: string, openingId: string): Promise<void>
  getCompanyGuidance(): Promise<CompanyGuidance>
  setCompanyGuidance(body: string): Promise<CompanyGuidance>
  getApprovalDelivery(): Promise<ApprovalDeliveryView>
  setApprovalDelivery(delivery: ApprovalDelivery): Promise<ApprovalDelivery>
  getOpeningGuidance(openingId: string): Promise<OpeningGuidance>
  setOpeningGuidance(openingId: string, body: string): Promise<OpeningGuidance>
  getCandidateAnswers(openingId: string): Promise<CandidateAnswers>
  changeCandidateAnswer(openingId: string, answerId: string, answer: string): Promise<CandidateAnswers>
  removeCandidateAnswer(openingId: string, answerId: string): Promise<CandidateAnswers>
  getRejections(openingId: string): Promise<RejectionsReview>
  listOpeningPeople(openingId: string): Promise<OpeningPerson[]>
  addTrial(openingId: string, trial: NewTrial): Promise<OpeningSetup>
  removeTrial(openingId: string, kind: TrialKind): Promise<OpeningSetup>
  listScenarios(): Promise<Scenario[]>
  addScenario(input: ScenarioInput): Promise<Scenario>
  removeScenario(scenarioId: string): Promise<void>
  listWritingAssessments(): Promise<WritingAssessment[]>
  addWritingAssessment(input: WritingAssessmentInput): Promise<WritingAssessment>
  updateWritingAssessment(assessmentId: string, input: WritingAssessmentInput): Promise<WritingAssessment>
  archiveWritingAssessment(assessmentId: string): Promise<void>
  setWritingAssessment(openingId: string, assessmentId: string | null): Promise<OpeningSetup>
  getTrialCalls(trialId: string): Promise<TrialCalls>
  getTrialExercise(trialId: string): Promise<TrialExercise | null>
  getCallBoard(): Promise<CallBoardRow[]>
  getTeamAverages(): Promise<TeamAverages>
  previewCallLink(applicationId: string, until: string): Promise<CallLink>
  renewCallLink(applicationId: string, until: string): Promise<{ sent: boolean }>
  listCallPlans(): Promise<OpeningCallPlan[]>
  saveCallPlan(openingId: string, plan: CallPlan): Promise<CallPlan>
  listCallExercises(): Promise<CallExerciseEntry[]>
  addCallExercise(input: CallExerciseInput): Promise<CallExerciseEntry>
  removeCallExercise(exerciseId: string): Promise<void>
  callAudioUrl(trialId: string, callId: string): string | null
  getMailbox(): Promise<Mailbox>
  getLinkedIn(): Promise<LinkedInConnection>
  connectLinkedIn(): Promise<string>
  disconnectLinkedIn(): Promise<boolean>
  disconnectMailbox(): Promise<boolean>
  mailboxConnectUrl(): string
  listChallenges(scope?: 'active' | 'all'): Promise<Challenge[]>
  importChallenge(file: Blob): Promise<ChallengeImport>
  checkChallenge(challengeId: string): Promise<Challenge>
  publishChallenge(challengeId: string): Promise<Challenge>
  unpublishChallenge(challengeId: string): Promise<Challenge>
  getChallenge(challengeId: string): Promise<FullChallenge>
  saveChallenge(challengeId: string, settings: ChallengeSettings): Promise<FullChallenge>
  addChallenge(input: ChallengeInput): Promise<Challenge>
  archiveChallenge(challengeId: string): Promise<void>
  getPrepKit(): Promise<{ kit: PrepKit; standard: PrepKit }>
  getCodingEnvironment(): Promise<CodingEnvironment>
  listCodingActivity(): Promise<CodingActivityEntry[]>
  getCodingSpend(): Promise<number>
  savePrepKit(kit: PrepKit): Promise<PrepKit>
  getCodingTrial(trialId: string): Promise<CodingTrialReport>
  getCodingRecording(sessionId: string, agent?: string): Promise<string>
  reviewCodingAttempt(sessionId: string, review: CodingReviewInput): Promise<CodingReviews>
  decideCodingAttempt(sessionId: string, decision: CodingDecision): Promise<CodingDecisionResult>
  generateCodingDefense(sessionId: string): Promise<CodingDefense>
  setCodingPlan(trialId: string, plan: CodingPlan): Promise<CodingPlan>
  listRecentPlans(): Promise<RecentPlan[]>
  previewCodingNotice(applicationId: string): Promise<CodingNotice>
  sendCodingNotice(applicationId: string, byEmail?: boolean): Promise<void>
  listCodingInvitable(): Promise<CodingInvitable[]>
  getCodingSetup(trialId: string): Promise<CodingPlan>
  previewCodingInvite(applicationId: string, plan: CodingPlan): Promise<CodingNotice>
  sendCodingInvites(
    applicationIds: readonly string[],
    plan: CodingPlan,
    byEmail?: boolean,
  ): Promise<CodingInviteResult[]>
  getCodingBoard(): Promise<CodingBoard>
  listLiveAttempts(): Promise<LiveAttempt[]>
  getLiveSession(sessionId: string): Promise<LiveSession>
  getBroughtSetup(sessionId: string): Promise<BroughtSetup>
  extendAttempt(sessionId: string, minutes: number): Promise<LiveAttempt>
  cutAttemptAi(sessionId: string): Promise<LiveAttempt>
  releaseAttemptBrowser(sessionId: string): Promise<LiveAttempt>
  endAttempt(sessionId: string): Promise<LiveAttempt>
  sendAttemptMessage(sessionId: string, text: string): Promise<void>
  addAttemptNote(sessionId: string, text: string, atSeconds: number): Promise<void>
  getAttemptAgents(sessionId: string): Promise<LiveAgent[]>
  getAttemptChanges(sessionId: string, agent: string): Promise<string>
  getAttemptFiles(sessionId: string): Promise<WatchedFile[]>
  getAttemptFile(sessionId: string, path: string): Promise<WatchedDoc>
  attemptFileUrl(
    sessionId: string,
    path: string,
    options?: { version?: number | null; download?: boolean },
  ): string
  attemptBrowser(sessionId: string, origin: string): AttemptBrowser
  attemptTerminal(sessionId: string, origin: string, agent: string): AttemptTerminal
  personNames(): Promise<Record<string, string>>
}

const orgPeopleSchema = z.object({ people: z.array(z.object({ id: z.string(), name: z.string() })) })

export class ChallengeImportError extends Error {
  constructor(
    readonly code: ChallengeImportErrorCode,
    readonly files: string[],
  ) {
    super(`challenge import: ${code}`)
  }
}

export type AttemptBrowser =
  { kind: 'socket'; url: string } | { kind: 'replay'; load(): Promise<BrowserState> }

export type AttemptTerminal = { kind: 'socket'; url: string } | { kind: 'replay'; text: string }

export const setupTestSample = 40

export function createHttpRecruitingClient(
  fetcher: typeof fetch = (input, init) => fetch(input, init),
  basePath = '/api/recruiting',
): RecruitingClient {
  const id = encodeURIComponent
  const read = <Schema extends z.ZodType>(path: string, schema: Schema) =>
    fetchJson(`${basePath}${path}`, schema, {}, fetcher)
  const send = async (
    path: string,
    body: unknown = {},
    method: 'POST' | 'DELETE' = 'POST',
    keepalive = false,
  ): Promise<void> => {
    const response = await fetcher(`${basePath}${path}`, {
      method,
      credentials: 'same-origin',
      keepalive,
      headers:
        method === 'POST'
          ? { accept: 'application/json', 'content-type': 'application/json' }
          : { accept: 'application/json' },
      body: method === 'POST' ? JSON.stringify(body) : undefined,
    })
    if (!response.ok) throw new ApiError(response.status, `${basePath}${path}`)
  }
  const write = <Schema extends z.ZodType>(
    path: string,
    schema: Schema,
    body: unknown = {},
    method: 'POST' | 'PUT' = 'POST',
  ) =>
    fetchJson(
      `${basePath}${path}`,
      schema,
      { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
      fetcher,
    )
  const setupPath = (openingId: string) => `/openings/${id(openingId)}/setup`
  const writeDraft = async (path: string, body: unknown, onDraft?: DraftListener) => {
    if (!onDraft) return (await write(path, requestedOpeningSchema, body)).opening
    const url = `${basePath}${path}`
    const response = await fetcher(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { accept: 'text/event-stream', 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw new ApiError(response.status, url)
    if (!response.headers.get('content-type')?.includes('text/event-stream')) {
      return requestedOpeningSchema.parse(await response.json()).opening
    }
    let landed: RequestedOpening | null = null
    let failed: number | null = null
    await readEvents(response, ({ event, data }) => {
      const parsed: unknown = JSON.parse(data)
      if (event === 'draft') {
        const piece = draftPieceOf(parsed)
        if (piece) onDraft(piece)
      } else if (event === 'opening') landed = requestedOpeningSchema.parse(parsed).opening
      else if (event === 'failure') failed = z.object({ status: z.number().int() }).parse(parsed).status
    })
    if (landed) return landed
    throw new ApiError(failed ?? 502, url)
  }

  return {
    listOpenings: (status) => read(`/openings?status=${status}`, openingsListSchema),
    requestOpening: (text, onDraft) => writeDraft('/requests', { text }, onDraft),
    getRequestedOpening: async (openingId, scope = 'all') =>
      (await read(withScope(`/openings/${id(openingId)}/request`, scope), requestedOpeningSchema)).opening,
    answerIntake: (openingId, answers, onDraft) =>
      writeDraft(`/openings/${id(openingId)}/answers`, { answers }, onDraft),
    getOpening: (openingId) => read(`/openings/${id(openingId)}`, openingDetailSchema),
    getOpeningSetup: (openingId) => read(setupPath(openingId), openingSetupSchema),
    listLeaders: async () => (await read('/leaders', leadersSchema)).leaders,
    changeManager: (openingId, managerId) =>
      write(`/openings/${id(openingId)}/manager`, openingDetailSchema, { managerId }, 'PUT'),
    getOpeningText: async (openingId) =>
      (await read(`/openings/${id(openingId)}/draft`, openingTextDetailSchema)).opening,
    saveOpeningText: async (openingId, text) =>
      (await write(`/openings/${id(openingId)}/text`, openingTextDetailSchema, text, 'PUT')).opening,
    getOpeningSources: (openingId) => read(`/openings/${id(openingId)}/sources`, openingSourcesSchema),
    decide: (decisionId, optionId) => send(`/decisions/${id(decisionId)}`, { optionId }),
    undoActivity: (activityId) => send(`/activities/${id(activityId)}/undo`, {}, 'POST', true),
    askAgent: async (openingId, text) =>
      (await write(`/openings/${id(openingId)}/requests`, askedSchema, { text })).request ?? null,
    retryRequest: async (openingId, requestId) =>
      (await write(`/openings/${id(openingId)}/requests/${id(requestId)}/retry`, askedSchema)).request ??
      null,
    getApplication: (applicationId, scope = 'all') =>
      read(withScope(`/applications/${id(applicationId)}`, scope), applicationSchema),
    getApplicationInsider: async (applicationId) =>
      (await read(`/applications/${id(applicationId)}/insider`, insiderResponseSchema)).insider,
    markApplicationInsider: async (applicationId, personId) =>
      (await write(`/applications/${id(applicationId)}/insider`, insiderResponseSchema, { personId }))
        .insider,
    listConversations: (options) =>
      read(options?.summary ? '/conversations?summary=1' : '/conversations', conversationsSchema),
    listMine: () => read('/mine', leaderOpeningsSchema),
    getMine: (openingId) => read(`/mine/${id(openingId)}`, leaderOpeningSchema),
    getInterviewTranscript: async (interviewId) =>
      (await read(`/interviews/${id(interviewId)}/transcript`, interviewTranscriptSchema)).lines,
    askAboutApplication: (applicationId, text) =>
      send(`/applications/${id(applicationId)}/requests`, { text }),
    answerTeamQuestion: (applicationId, questionId, answer) =>
      send(`/applications/${id(applicationId)}/team-questions/${id(questionId)}/answer`, { answer }),
    settleContact: (applicationId, decision) =>
      send(`/applications/${id(applicationId)}/contact-offer`, decision),
    approveForOffer: (applicationId) => send(`/applications/${id(applicationId)}/approve-for-offer`),
    rejectWithFeedback: (applicationId) =>
      send(`/applications/${id(applicationId)}/reject`, { feedback: true }),
    getConversationHold: async (openingId, applicationId) => {
      const path = `/openings/${id(openingId)}/applications`
      const { applications } = await read(path, applicationCardsSchema)
      const found = applications.find((card) => card.id === applicationId)
      if (!found) throw new ApiError(404, `${basePath}${path}`)
      return found
    },
    takeOverConversation: async (applicationId) =>
      (await write(`/applications/${id(applicationId)}/takeover`, conversationHoldSchema)).application,
    handBackConversation: async (applicationId) =>
      (await write(`/applications/${id(applicationId)}/handback`, conversationHoldSchema)).application,
    writeToCandidate: (applicationId, text) => send(`/applications/${id(applicationId)}/messages`, { text }),
    listAssessments: async () => (await read('/assessments', assessmentsListSchema)).assessments,
    setPassRule: (openingId, stageId, rule) =>
      write(`${setupPath(openingId)}/stages/${id(stageId)}/pass-rule`, openingSetupSchema, { rule }),
    testOpeningSetup: (openingId, sample) =>
      write(`${setupPath(openingId)}/test`, openingSetupSchema, { sample }),
    publishOpeningSetup: (openingId) => write(`${setupPath(openingId)}/publish`, openingSetupSchema),
    setFeedbackChannel: (openingId, channel) =>
      write(`${setupPath(openingId)}/feedback-channel`, openingSetupSchema, { channel }, 'PUT'),
    setMessageApproval: (openingId, kind, required) =>
      write(`${setupPath(openingId)}/message-approval`, openingSetupSchema, { kind, required }, 'PUT'),
    getStandardApproval: async () =>
      (await read('/settings/message-approval', messageApprovalSavedSchema)).approval,
    setStandardApproval: async (approval) =>
      (await write('/settings/message-approval', messageApprovalSavedSchema, approval, 'PUT')).approval,
    getWaitingFeedback: (openingId) => read(`/openings/${id(openingId)}/feedback`, waitingFeedbackSchema),
    sendFeedback: (applicationId, text) =>
      send(`/applications/${id(applicationId)}/feedback/approve`, { text }),
    holdFeedback: async (applicationId) =>
      (await write(`/applications/${id(applicationId)}/feedback/hold`, heldFeedbackSchema, {})).sendsAt,
    keepCandidate: (applicationId) => send(`/applications/${id(applicationId)}/feedback/keep`),
    approveReply: (applicationId, draftId, text) =>
      send(`/applications/${id(applicationId)}/reply/approve`, { draftId, text }),
    discardReply: (applicationId, draftId) =>
      send(`/applications/${id(applicationId)}/reply/discard`, { draftId }),
    setListing: (openingId, listed) =>
      write(`${setupPath(openingId)}/listing`, openingSetupSchema, { listed }, 'PUT'),
    setQuestions: (openingId, questions) =>
      write(`${setupPath(openingId)}/questions`, openingSetupSchema, { questions }, 'PUT'),
    listProspects: async (openingId) =>
      (await read(`/openings/${id(openingId)}/prospects`, prospectsSchema)).prospects,
    sendRoom: (openingId) => read(`/openings/${id(openingId)}/prospects/room`, sendRoomSchema),
    searchProspects: async (openingId) =>
      (await write(`/openings/${id(openingId)}/prospects/search`, prospectFoundSchema)).prospects.length,
    discardProspect: (prospectId) => send(`/prospects/${id(prospectId)}/discard`),
    editOutreach: async (prospectId, draft) =>
      (await write(`/prospects/${id(prospectId)}/outreach`, prospectUpdatedSchema, draft, 'PUT')).prospect,
    markContacted: async (prospectId) =>
      (await write(`/prospects/${id(prospectId)}/contacted`, prospectUpdatedSchema, {})).prospect,
    approveProspects: async (openingId, prospectIds) =>
      (await write(`/openings/${id(openingId)}/prospects/approve`, prospectsApprovedSchema, { prospectIds }))
        .approved,
    listInternalMatches: (openingId) =>
      read(`/openings/${id(openingId)}/internal-matches`, internalMatchesSchema),
    checkInternalMatches: (openingId) =>
      write(`/openings/${id(openingId)}/internal-matches/check`, internalMatchesSchema),
    editInternalMatch: (matchId, changes) =>
      write(`/internal-matches/${id(matchId)}`, internalMatchesSchema, changes, 'PUT'),
    inviteInternalMatch: (matchId, input) =>
      write(`/internal-matches/${id(matchId)}/invite`, internalMatchesSchema, input),
    dismissInternalMatch: (matchId) =>
      write(`/internal-matches/${id(matchId)}/dismiss`, internalMatchesSchema),
    restoreInternalMatch: (matchId) =>
      write(`/internal-matches/${id(matchId)}/restore`, internalMatchesSchema),
    getTalentPool: (query) =>
      read(`/talent-pool${query?.trim() ? `?q=${id(query.trim())}` : ''}`, talentPoolSchema),
    proposeFromPool: async (applicationId, openingId) => {
      await write(`/talent-pool/${id(applicationId)}/propose`, poolProposedSchema, { openingId })
    },
    getCompanyGuidance: () => read('/guidance', companyGuidanceSchema),
    setCompanyGuidance: (body) => write('/guidance', companyGuidanceSchema, { body }, 'PUT'),
    getApprovalDelivery: () => read('/settings/approval-delivery', approvalDeliveryViewSchema),
    setApprovalDelivery: async (delivery) =>
      (await write('/settings/approval-delivery', approvalDeliverySavedSchema, delivery, 'PUT')).delivery,
    getOpeningGuidance: (openingId) => read(`/openings/${id(openingId)}/guidance`, openingGuidanceSchema),
    setOpeningGuidance: (openingId, body) =>
      write(`/openings/${id(openingId)}/guidance`, openingGuidanceSchema, { body }, 'PUT'),
    getCandidateAnswers: (openingId) =>
      read(`/openings/${id(openingId)}/candidate-answers`, candidateAnswersSchema),
    changeCandidateAnswer: (openingId, answerId, answer) =>
      write(
        `/openings/${id(openingId)}/candidate-answers/${id(answerId)}`,
        candidateAnswersSchema,
        { answer },
        'PUT',
      ),
    removeCandidateAnswer: async (openingId, answerId) => {
      await send(`/openings/${id(openingId)}/candidate-answers/${id(answerId)}`, undefined, 'DELETE')
      return read(`/openings/${id(openingId)}/candidate-answers`, candidateAnswersSchema)
    },
    getRejections: (openingId) => read(`/openings/${id(openingId)}/rejections`, rejectionsReviewSchema),
    listOpeningPeople: async (openingId) =>
      (await read(`/openings/${id(openingId)}/applications`, openingPeopleSchema)).applications,
    addTrial: async (openingId, trial) => {
      await send(`/openings/${id(openingId)}/trials`, trial)
      return read(setupPath(openingId), openingSetupSchema)
    },
    removeTrial: async (openingId, kind) => {
      await send(`/openings/${id(openingId)}/trials/${id(kind)}`, undefined, 'DELETE')
      return read(setupPath(openingId), openingSetupSchema)
    },
    listScenarios: async () => (await read('/sales-call/scenarios', scenariosListSchema)).scenarios,
    addScenario: async (input) =>
      (await write('/sales-call/scenarios', scenarioCreatedSchema, input)).scenario,
    removeScenario: (scenarioId) => send(`/sales-call/scenarios/${id(scenarioId)}`, undefined, 'DELETE'),
    listWritingAssessments: async () =>
      (await read('/writing-assessments', writingAssessmentsListSchema)).assessments,
    addWritingAssessment: (input) => write('/writing-assessments', writingAssessmentSchema, input),
    updateWritingAssessment: (assessmentId, input) =>
      write(`/writing-assessments/${id(assessmentId)}`, writingAssessmentSchema, input, 'PUT'),
    archiveWritingAssessment: (assessmentId) => send(`/writing-assessments/${id(assessmentId)}/archive`),
    setWritingAssessment: (openingId, assessmentId) =>
      write(`${setupPath(openingId)}/writing-assessment`, openingSetupSchema, { assessmentId }, 'PUT'),
    getTrialCalls: (trialId) => read(`/sales-call/trials/${id(trialId)}/calls`, trialCallsSchema),
    getTrialExercise: async (trialId) =>
      (await read(`/sales-call/trials/${id(trialId)}/exercise`, trialExerciseSchema)).exercise,
    previewCallLink: (applicationId, until) =>
      read(`/applications/${id(applicationId)}/call-link?until=${until}`, callLinkSchema),
    renewCallLink: (applicationId, until) =>
      write(`/applications/${id(applicationId)}/call-link`, callLinkSentSchema, { until }),
    getTeamAverages: () => read('/sales-call/team-averages', teamAveragesSchema),
    getCallBoard: async () => (await read('/sales-call/board', callBoardSchema)).rows,
    listCallPlans: async () => (await read('/sales-call/plans', callPlansSchema)).openings,
    saveCallPlan: async (openingId, plan) =>
      (await write(`/sales-call/plans/${id(openingId)}`, callPlanSavedSchema, plan, 'PUT')).plan,
    listCallExercises: async () => (await read('/sales-call/exercises', callExercisesSchema)).exercises,
    addCallExercise: async (input) =>
      (await write('/sales-call/exercises', callExerciseCreatedSchema, input)).exercise,
    removeCallExercise: (exerciseId) => send(`/sales-call/exercises/${id(exerciseId)}`, undefined, 'DELETE'),
    callAudioUrl: (trialId, callId) =>
      `${basePath}/sales-call/trials/${id(trialId)}/calls/${id(callId)}/audio`,
    getMailbox: () => read('/mailbox', mailboxSchema),
    getLinkedIn: () => read('/linkedin', linkedInConnectionSchema),
    connectLinkedIn: async () => (await write('/linkedin/connect', linkedInLinkSchema)).url,
    disconnectLinkedIn: async () =>
      (await write('/linkedin/disconnect', mailboxDisconnectSchema)).disconnected,
    disconnectMailbox: async () => (await write('/mailbox/disconnect', mailboxDisconnectSchema)).disconnected,
    mailboxConnectUrl: () => `${basePath}/mailbox/connect`,
    listChallenges: async (scope = 'active') =>
      (
        await read(
          scope === 'all' ? '/coding/challenges?status=all' : '/coding/challenges',
          challengesListSchema,
        )
      ).challenges,
    importChallenge: async (file) => {
      const path = `${basePath}/coding/challenges/import`
      const response = await fetcher(path, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { accept: 'application/json', 'content-type': 'application/zip' },
        body: file,
      })
      if (response.status === 413) throw new ChallengeImportError('too_large', [])
      if (response.status === 400) {
        const parsed = challengeImportErrorSchema.safeParse(await response.json().catch(() => null))
        if (parsed.success) throw new ChallengeImportError(parsed.data.error, parsed.data.files)
      }
      if (!response.ok) throw new ApiError(response.status, path)
      return challengeImportSchema.parse(await response.json())
    },
    checkChallenge: async (challengeId) =>
      (await write(`/coding/challenges/${id(challengeId)}/check`, challengeResultSchema)).challenge,
    publishChallenge: async (challengeId) =>
      (await write(`/coding/challenges/${id(challengeId)}/publish`, challengeResultSchema)).challenge,
    unpublishChallenge: async (challengeId) =>
      (await write(`/coding/challenges/${id(challengeId)}/unpublish`, challengeResultSchema)).challenge,
    getChallenge: async (challengeId) =>
      (await read(`/coding/challenges/${id(challengeId)}`, fullChallengeResultSchema)).challenge,
    saveChallenge: async (challengeId, settings) =>
      (await write(`/coding/challenges/${id(challengeId)}`, fullChallengeResultSchema, settings, 'PUT'))
        .challenge,
    addChallenge: async (input) =>
      (await write('/coding/challenges', challengeCreatedSchema, input)).challenge,
    archiveChallenge: (challengeId) => send(`/coding/challenges/${id(challengeId)}`, undefined, 'DELETE'),
    getCodingSpend: async () => (await read('/coding/spend', codingSpendSchema)).spentUsd,
    getPrepKit: () => read('/coding/prep', prepKitResultSchema),
    getCodingEnvironment: () => read('/coding/environment', codingEnvironmentSchema),
    listCodingActivity: async () => (await read('/coding/activity', codingActivitySchema)).entries,
    savePrepKit: async (kit) => (await write('/coding/prep', prepKitResultSchema, kit, 'PUT')).kit,
    getCodingTrial: (trialId) => read(`/coding/trials/${id(trialId)}`, codingAttemptsSchema),
    getCodingRecording: async (sessionId, agent = 'main') => {
      const path = `${basePath}/coding/sessions/${id(sessionId)}/recording?agent=${encodeURIComponent(agent)}`
      const response = await fetcher(path, {
        credentials: 'same-origin',
        headers: { accept: 'application/x-asciicast' },
      })
      if (!response.ok) throw new ApiError(response.status, path)
      return response.text()
    },
    reviewCodingAttempt: (sessionId, review) =>
      write(`/coding/sessions/${id(sessionId)}/review`, codingReviewsSchema, review, 'PUT'),
    decideCodingAttempt: (sessionId, decision) =>
      write(`/coding/sessions/${id(sessionId)}/decision`, codingDecisionResultSchema, {
        decision,
        note: null,
      }),
    generateCodingDefense: async (sessionId) =>
      (await write(`/coding/sessions/${id(sessionId)}/defense`, codingDefenseResultSchema, {})).defense,
    setCodingPlan: async (trialId, plan) =>
      (await write(`/coding/trials/${id(trialId)}/plan`, codingPlanResultSchema, plan, 'PUT')).plan,
    listRecentPlans: async () => (await read('/coding/plans', recentPlansSchema)).plans,
    previewCodingNotice: (applicationId) =>
      read(`/applications/${id(applicationId)}/coding-notice`, codingNoticeSchema),
    sendCodingNotice: async (applicationId, byEmail = false) => {
      await write(`/applications/${id(applicationId)}/coding-notice`, codingNoticeSentSchema, { byEmail })
    },
    listCodingInvitable: async () => (await read('/coding/invites/people', codingInvitablesSchema)).people,
    getCodingSetup: async (trialId) =>
      (await read(`/coding/trials/${id(trialId)}/plan`, codingPlanResultSchema)).plan,
    previewCodingInvite: (applicationId, plan) =>
      write('/coding/invites/preview', codingNoticeSchema, { applicationId, plan }),
    sendCodingInvites: async (applicationIds, plan, byEmail = false) =>
      (await write('/coding/invites', codingInviteResultsSchema, { applicationIds, plan, byEmail })).results,
    getCodingBoard: () => read('/coding/board', codingBoardSchema),
    listLiveAttempts: async () => (await read('/coding/live', liveAttemptsSchema)).attempts,
    getLiveSession: (sessionId) => read(`/coding/sessions/${id(sessionId)}`, liveSessionSchema),
    getBroughtSetup: async (sessionId) =>
      (await read(`/coding/sessions/${id(sessionId)}/setup`, broughtSetupResultSchema)).setup,
    extendAttempt: async (sessionId, minutes) =>
      (await write(`/coding/sessions/${id(sessionId)}/extend`, liveAttemptResultSchema, { minutes })).attempt,
    cutAttemptAi: async (sessionId) =>
      (await write(`/coding/sessions/${id(sessionId)}/cut-ai`, liveAttemptResultSchema)).attempt,
    releaseAttemptBrowser: async (sessionId) =>
      (await write(`/coding/sessions/${id(sessionId)}/release-browser`, liveAttemptResultSchema)).attempt,
    endAttempt: async (sessionId) =>
      (await write(`/coding/sessions/${id(sessionId)}/end`, liveAttemptResultSchema)).attempt,
    sendAttemptMessage: async (sessionId, text) => {
      await write(`/coding/sessions/${id(sessionId)}/messages`, remarkSavedSchema, { text })
    },
    addAttemptNote: async (sessionId, text, atSeconds) => {
      await write(`/coding/sessions/${id(sessionId)}/notes`, remarkSavedSchema, { text, atSeconds })
    },
    getAttemptAgents: async (sessionId) =>
      (await read(`/coding/sessions/${id(sessionId)}/agents`, liveAgentsSchema)).agents,
    getAttemptChanges: async (sessionId, agent) =>
      (await read(`/coding/sessions/${id(sessionId)}/changes?agent=${id(agent)}`, liveChangesSchema)).diff,
    getAttemptFiles: async (sessionId) =>
      (await read(`/coding/sessions/${id(sessionId)}/files`, watchedFilesSchema)).files,
    getAttemptFile: (sessionId, path) =>
      read(`/coding/sessions/${id(sessionId)}/file?path=${id(path)}`, watchedDocSchema),
    attemptFileUrl: (sessionId, path, options = {}) =>
      `${basePath}/coding/sessions/${id(sessionId)}/raw?path=${id(path)}${options.version ? `&v=${options.version}` : ''}${options.download ? '&download=1' : ''}`,
    attemptBrowser: (sessionId, origin) => ({
      kind: 'socket',
      url: `${origin.replace(/^http/, 'ws')}${basePath}/coding/sessions/${id(sessionId)}/browser/live`,
    }),
    attemptTerminal: (sessionId, origin, agent) => ({
      kind: 'socket',
      url: `${origin.replace(/^http/, 'ws')}${basePath}/coding/sessions/${id(sessionId)}/terminal?agent=${id(agent)}`,
    }),
    personNames: async () => {
      const chart = await fetchJson('/api/org/chart', orgPeopleSchema, {}, fetcher)
      return Object.fromEntries(chart.people.map((person) => [person.id, person.name]))
    },
  }
}
