import { createHash, randomBytes } from 'node:crypto'
import type { ModelGateway } from '../../agents/gateway.js'
import type { Viewer } from '../../core/types.js'
import { isPeopleTeam } from '../../flows/policy.js'
import type { TrialKind } from '../../flows/types.js'
import type { Reader } from '../../security/audit.js'
import { agentReader, logFailure, RecruitingError } from '../context.js'
import type { TrialOutcome, TrialProvider } from '../ports.js'
import type { TrialSession, TrialStore } from '../trials/store.js'
import type { TrialResult } from '../types.js'
import type { AgentClient, AgentFactory } from './agent.js'
import { type AgentView, CandidateAgents, MAIN_AGENT } from './agents.js'
import { type Board, boardRow, boardSets, weekOf } from './board.js'
import { browserKeyHash } from './browser-lock.js'
import { callKind } from './call-kind.js'
import {
  type Challenge,
  CODING_MODELS,
  type CodingFormat,
  type CodingModel,
  candidateFiles,
} from './challenge.js'
import { changesOutside, IGNORED } from './changes.js'
import { ChallengeChecker } from './checking.js'
import { type Defense, defensePrompt, defenseSchema, defenseSystem } from './defense.js'
import { freePractice, isFreePractice } from './free-practice.js'
import { keyHash } from './gateway.js'
import {
  clip,
  evaluationPrompt,
  evaluationSchema,
  evaluationSystem,
  finalScore,
  MAX_DIFF_CHARS,
  toEvaluation,
} from './grading.js'
import { type CodingLocale, codingLocaleOf } from './locale.js'
import { installedServers, type RemoteMcpServer } from './mcp-servers.js'
import { localizedKit, oppositeMark, type PrepKit, type PrepMark, prepOpensAt } from './prep.js'
import {
  agentToken,
  type SandboxDriver,
  type SandboxNetwork,
  SandboxUnavailableError,
  type TaskRole,
} from './sandbox.js'
import {
  allowedSetup,
  type BringPolicy,
  type CandidateSetup,
  checkSetup,
  isEmptySetup,
  SetupError,
  type SetupView,
  setupView,
} from './setup.js'
import type {
  CheckResult,
  CodingDecision,
  CodingRemark,
  CodingSession,
  CodingStore,
  RemarkKind,
  ReviewInput,
} from './store.js'
import { withModel } from './store.js'
import { hiddenCounts, sumCounts, testCounts, visibleCommandOf } from './visible-tests.js'
import { Watchers } from './watchers.js'

export const CODING_INVITE_DAYS = 7
const DAY_MS = 24 * 60 * 60 * 1000
const MAX_SCHEDULE_DAYS = 120
const MAX_RECENT_PLANS = 8

export type CodingPlan = {
  challengeIds: string[]
  minutes: number
  locale: CodingLocale
  scheduledAt: string | null
  format: CodingFormat
  model: CodingModel | null
  budgetUsd: number | null
}
export type RecentPlan = Omit<CodingPlan, 'scheduledAt'> & { trialId: string; openingTitle: string }

const MIN_BUDGET_USD = 0.01

export function leftOf(
  budgetUsd: number | null | undefined,
  attempts: readonly Pick<CodingSession, 'spentUsd'>[],
): number | undefined {
  if (!budgetUsd) return undefined
  const spent = attempts.reduce((sum, attempt) => sum + attempt.spentUsd, 0)
  return Math.max(MIN_BUDGET_USD, Math.floor((budgetUsd - spent) * 100) / 100)
}

const sumOfBudgets = (challenges: readonly Challenge[]) =>
  challenges.reduce((sum, { budgetUsd }) => sum + budgetUsd, 0)

const termsOf = (plan: TrialSession['plan']): Pick<CodingPlan, 'format' | 'model' | 'budgetUsd'> => ({
  format: plan.format ?? 'home',
  model: CODING_MODELS.find((model) => model === plan.model) ?? null,
  budgetUsd: plan.budgetUsd ?? null,
})

export function schedulable(at: string | null, now: Date): boolean {
  if (at === null) return true
  const wait = Date.parse(at) - now.getTime()
  return wait > 0 && wait <= MAX_SCHEDULE_DAYS * DAY_MS
}

export const expiryFor = (invitedAt: string, scheduledAt: string | null) =>
  new Date(
    Math.max(
      Date.parse(invitedAt) + CODING_INVITE_DAYS * DAY_MS,
      scheduledAt ? Date.parse(scheduledAt) + DAY_MS : 0,
    ),
  )
export const MAX_ATTEMPTS = 2
const START_TIMEOUT_MS = 10 * 60_000
const GRADING_TIMEOUT_MS = 20 * 60_000
const SETUP_TIMEOUT_MS = 8 * 60_000
const CHECK_TIMEOUT_MS = 5 * 60_000
export const MAX_EXTRA_MINUTES = 240
export const LONG_PASTE_CHARS = 40
const MAX_PASTES = 500
const MAX_WORK_EVENTS = 2_000
const TEST_TIMEOUT_MS = 80_000
const SNAPSHOT_EVERY_MS = 60_000
export const MAX_RESTARTS = 3
const MAX_TEST_OUTPUT = 30_000
const BINARY_PROBE = 8_000
const LIVE_STATUSES: CodingSession['status'][] = ['starting', 'running']
const OPEN_STATUSES: CodingSession['status'][] = ['starting', 'running', 'grading']
const RETRY_FLOOR_MINUTES = 10
const NEXT_FLOOR_MS = 60_000
const CODING_PREFIX = 'c_'

export const codingTokenHash = (token: string) => `coding:${createHash('sha256').update(token).digest('hex')}`
export const isCodingToken = (token: string) => token.startsWith(CODING_PREFIX)

const baselineCommand = [
  'git init -q',
  `printf '%s\\n' ${IGNORED.map((entry) => `'${entry}'`).join(' ')} >> .git/info/exclude`,
  'git add -A',
  'git commit -qm "Ponto de partida" --allow-empty',
  'git tag colmeia-start',
].join(' && ')

const CLEAR_GIT_LOCKS = "find .git -name '*.lock' -type f -delete"

const newKey = () => `sk-colmeia-${randomBytes(24).toString('base64url')}`

export function gatewayBaseUrl(gatewayUrl: string): string {
  const url = new URL(gatewayUrl)
  return url.pathname === '/' ? `${url.origin}/hooks/recruiting/sandbox` : gatewayUrl.replace(/\/+$/, '')
}

const agentModel = (model: string) => model.replace(/^.*\//, '').replaceAll('.', '-')

export type CodingFunnel = {
  advance(viewer: Viewer, trial: TrialSession, note: string | null): Promise<void>
  reject(viewer: Viewer, trial: TrialSession, reason: string | null): Promise<void>
  talk(viewer: Viewer, trial: TrialSession, note: string | null): Promise<void>
  nameOf(personId: string): Promise<string>
}

export type CodingDeps = {
  store: CodingStore
  trials: TrialStore
  gateway: ModelGateway
  sandbox: SandboxDriver | null
  network: SandboxNetwork | null
  remoteMcp: boolean
  agentSecret: string
  agents: AgentFactory
  baseUrl: string
  now: () => Date
  funnel?: CodingFunnel
}

export type AttemptView = {
  status: CodingSession['status']
  startedAt: string
  restartedAt: string | null
  deadlineAt: string
  submittedAt: string | null
  budgetUsd: number
  spentUsd: number
  failed: boolean
  aiCut: boolean
}

export type LiveAttempt = AttemptView & {
  id: string
  trialId: string
  candidateName: string
  openingTitle: string
  challengeTitle: string | null
  aiCutAt: string | null
  browserReleased: boolean
  extraMinutes: number
  position: number
  practice: boolean
}

export type CodingTrialView = {
  id: string
  status: TrialSession['status']
  started: boolean
  plan: CodingPlan | null
}

type Readiness = { host: string } | { waiting: true } | { failed: string; error: Error }

export type RemarkView = CodingRemark & { authorName: string | null }

export type CodingEnvironment = {
  ready: boolean
  open: number
  ai: { last: { at: string; ok: boolean } | null; spentUsd: number; limitUsd: number }
}

export class CodingService {
  private readonly busy = new Set<string>()

  private readonly testing = new Set<string>()

  private readonly savedAt = new Map<string, number>()
  private readonly savedMinute = new Map<string, number>()

  private readonly watchers = new Watchers()

  readonly checker: ChallengeChecker

  readonly agents: CandidateAgents

  constructor(private readonly deps: CodingDeps) {
    this.checker = new ChallengeChecker(deps)
    this.agents = new CandidateAgents(deps.store, deps.now)
  }

  get enabled(): boolean {
    return this.deps.sandbox !== null && this.deps.network !== null
  }

  provider(fallback: TrialProvider): TrialProvider {
    return {
      invite: async (input) => {
        if (input.kind !== 'coding' || !this.enabled) return fallback.invite(input)
        const token = `${CODING_PREFIX}${randomBytes(24).toString('base64url')}`
        return {
          externalId: codingTokenHash(token),
          link: `${this.deps.baseUrl}/public/trial/${token}`,
          expiresAt: new Date(
            this.deps.now().getTime() + CODING_INVITE_DAYS * 24 * 60 * 60 * 1000,
          ).toISOString(),
        }
      },
      outcome: async (kind: TrialKind, externalId: string) => {
        if (kind !== 'coding' || !externalId.startsWith('coding:')) return fallback.outcome(kind, externalId)
        const session = await this.deps.trials.sessionByExternalId(externalId)
        if (!session) return { status: 'failed', reason: 'a prova não foi encontrada' }
        return this.outcomeOf(session)
      },
    }
  }

  private async outcomeOf(trial: TrialSession): Promise<TrialOutcome> {
    const attempts = await this.deps.store.sessionsOfTrial(trial.id)
    const latest = attempts.at(-1)
    if (!latest || attempts.some((attempt) => OPEN_STATUSES.includes(attempt.status)))
      return { status: 'pending' }
    if (latest.status === 'failed' && failuresAt(attempts, latest.position) < MAX_ATTEMPTS)
      return { status: 'pending' }
    const plan = await this.planOf(trial).catch(() => null)
    const total = Math.max(plan?.challenges.length ?? 1, latest.position + 1)
    const done = doneByPosition(attempts)
    if (!done.size) return { status: 'failed', reason: latest.error ?? 'a entrevista de código não terminou' }
    const parts = await Promise.all(
      [...done.values()].map(async (attempt) => ({
        attempt,
        challenge: await this.deps.store.challengeOf(attempt),
      })),
    )
    const score =
      Math.round(([...done.values()].reduce((sum, a) => sum + (a.score ?? 0), 0) / total) * 10) / 10
    return { status: 'done', score, result: resultOfSet(parts, total) }
  }

  private async open(token: string, statuses: readonly string[] = ['invited']): Promise<TrialSession> {
    const trial = isCodingToken(token)
      ? await this.deps.trials.sessionByExternalId(codingTokenHash(token))
      : undefined
    if (
      trial?.kind !== 'coding' ||
      !statuses.includes(trial.status) ||
      Date.parse(trial.expiresAt) <= this.deps.now().getTime()
    ) {
      throw new RecruitingError('not_found', 'trial not found')
    }
    return trial
  }

  private async challengeOf(trial: TrialSession): Promise<Challenge> {
    const planned = trial.plan.challengeId
      ? await this.deps.store.challenge(trial.plan.challengeId)
      : undefined
    if (planned) return planned
    const chosen = await this.deps.store.firstActiveChallenge()
    if (!chosen) throw new RecruitingError('invalid_state', 'no coding challenge')
    trial.plan = { ...trial.plan, challengeId: chosen.id }
    await this.deps.trials.setPlan(trial.id, trial.plan)
    return chosen
  }

  private async planOf(
    trial: TrialSession,
  ): Promise<{ challenges: Challenge[]; minutes: number; budgetUsd: number }> {
    const [{ challenges, minutes }, { personAiUsd }] = await Promise.all([
      this.plannedOf(trial),
      this.deps.store.prepKit(),
    ])
    return {
      challenges: challenges.map((challenge) => withModel(challenge, trial.plan.model)),
      minutes,
      budgetUsd: Math.min(trial.plan.budgetUsd ?? sumOfBudgets(challenges), personAiUsd),
    }
  }

  private async plannedOf(trial: TrialSession): Promise<{ challenges: Challenge[]; minutes: number }> {
    if (trial.plan.challengeIds?.length) {
      const challenges = await Promise.all(trial.plan.challengeIds.map((id) => this.deps.store.challenge(id)))
      if (challenges.some((challenge) => !challenge))
        throw new RecruitingError('invalid_state', 'a planned challenge is gone')
      const found = challenges as Challenge[]
      return {
        challenges: found,
        minutes: trial.plan.minutes ?? found.reduce((sum, challenge) => sum + challenge.durationMinutes, 0),
      }
    }
    const challenge = await this.challengeOf(trial)
    return { challenges: [challenge], minutes: trial.plan.minutes ?? challenge.durationMinutes }
  }

  async setPlan(trialId: string, input: CodingPlan): Promise<CodingPlan> {
    const trial = await this.deps.trials.sessionById(trialId)
    if (trial?.kind !== 'coding') throw new RecruitingError('not_found', 'trial not found')
    if (trial.status !== 'invited' || (await this.deps.store.sessionsOfTrial(trial.id)).length)
      throw new RecruitingError('invalid_state', 'the candidate already started')
    await this.requireOffer(input)
    const moved = (trial.plan.scheduledAt ?? null) !== input.scheduledAt
    if (moved && !schedulable(input.scheduledAt, this.deps.now()))
      throw new RecruitingError('invalid_input', 'the interview date is out of range')
    await this.deps.trials.setPlan(trial.id, { ...trial.plan, ...input })
    if (moved) await this.deps.trials.setExpiry(trial.id, expiryFor(trial.invitedAt, input.scheduledAt))
    return input
  }

  private async requireOffer({ challengeIds, budgetUsd }: CodingPlan): Promise<void> {
    const [{ personAiUsd }, ...found] = await Promise.all([
      this.deps.store.prepKit(),
      ...challengeIds.map((id) => this.deps.store.challenge(id)),
    ])
    const challenges = found.filter((challenge) => challenge?.status === 'active') as Challenge[]
    if (challenges.length !== found.length)
      throw new RecruitingError('unprocessable', 'only published challenges')
    if ((budgetUsd ?? sumOfBudgets(challenges)) > personAiUsd)
      throw new RecruitingError('invalid_input', 'the AI budget is over the cap of each person')
  }

  async checkPlan(plan: CodingPlan): Promise<void> {
    await this.requireOffer(plan)
    if (!schedulable(plan.scheduledAt, this.deps.now()))
      throw new RecruitingError('invalid_input', 'the interview date is out of range')
  }

  async hasStarted(trialId: string): Promise<boolean> {
    return (await this.deps.store.sessionsOfTrial(trialId)).length > 0
  }

  async setupOf(trialId: string): Promise<CodingPlan> {
    const trial = await this.deps.trials.sessionById(trialId)
    if (trial?.kind !== 'coding') throw new RecruitingError('not_found', 'trial not found')
    const { challenges, minutes } = await this.plannedOf(trial)
    return {
      challengeIds: challenges.map((challenge) => challenge.id),
      minutes,
      locale: codingLocaleOf(trial.plan.locale),
      scheduledAt: null,
      ...termsOf(trial.plan),
    }
  }

  async recentPlans(): Promise<RecentPlan[]> {
    const seen = new Map<string, RecentPlan>()
    for (const row of await this.deps.store.recentPlans()) {
      const locale = codingLocaleOf(row.plan.locale)
      const { challengeIds, minutes } = row.plan
      if (!challengeIds?.length || !minutes) continue
      const terms = termsOf(row.plan)
      const key = [challengeIds.join(','), minutes, locale, terms.format, terms.model, terms.budgetUsd].join(
        ':',
      )
      if (!seen.has(key))
        seen.set(key, {
          trialId: row.id,
          openingTitle: row.openingTitle,
          challengeIds,
          minutes,
          locale,
          ...terms,
        })
    }
    return [...seen.values()].slice(0, MAX_RECENT_PLANS)
  }

  async trialOf(applicationId: string): Promise<CodingTrialView | null> {
    const trial = await this.deps.store.trialOf(applicationId)
    if (!trial) return null
    const { challengeIds, minutes } = trial.plan
    const planned = challengeIds?.length && minutes ? { challengeIds, minutes } : null
    return {
      id: trial.id,
      status: trial.status,
      started: trial.started,
      plan: planned && {
        ...planned,
        locale: codingLocaleOf(trial.plan.locale),
        scheduledAt: trial.plan.scheduledAt ?? null,
        ...termsOf(trial.plan),
      },
    }
  }

  get secure(): boolean {
    return this.deps.baseUrl.startsWith('https:')
  }

  private async liveOf(trialId: string): Promise<CodingSession | null> {
    const latest = (await this.deps.store.sessionsOfTrial(trialId)).at(-1)
    if (latest && LIVE_STATUSES.includes(latest.status)) return latest
    const practice = await this.deps.store.practiceOf(trialId)
    return practice && LIVE_STATUSES.includes(practice.status) ? practice : null
  }

  async enterBrowser(token: string, key: string): Promise<void> {
    const session = await this.liveOf((await this.open(token, ['invited', 'done'])).id)
    if (!session) return
    const hash = browserKeyHash(key)
    if (session.browserKeyHash === hash) return
    if (await this.deps.store.claimBrowser(session.id, hash)) {
      if (session.browserKeyHash) await this.deps.store.addEvent(session.id, 'browser_change', null)
      return
    }
    await this.guardBrowser(token, key)
  }

  async guardBrowser(token: string, key: string | null): Promise<void> {
    const session = await this.liveOf((await this.open(token, ['invited', 'done'])).id)
    if (!session?.browserKeyHash) return
    if (!key || browserKeyHash(key) !== session.browserKeyHash)
      throw new RecruitingError('in_use', 'the interview is open in another browser')
  }

  async holdsBrowser(sessionId: string, key: string | null): Promise<boolean> {
    const session = await this.deps.store.session(sessionId)
    return !session?.browserKeyHash || (key !== null && browserKeyHash(key) === session.browserKeyHash)
  }

  async releaseBrowser(sessionId: string, actorId: string): Promise<LiveAttempt> {
    const session = await this.attemptOf(sessionId)
    if (!session.browserKeyHash || session.browserReleasedAt) return this.liveView(session)
    const browserReleasedAt = this.deps.now()
    if (!(await this.deps.store.update(session.id, LIVE_STATUSES, { browserReleasedAt })))
      throw new RecruitingError('invalid_state', 'the attempt is not open')
    await this.deps.store.addEvent(session.id, 'browser_release', actorId)
    return this.liveView({ ...session, browserReleasedAt: browserReleasedAt.toISOString() })
  }

  async overview(token: string) {
    const trial = await this.open(token, ['invited', 'done'])
    const closed = trial.status === 'done'
    const plan = await this.planOf(trial)
    const attempts = await this.deps.store.sessionsOfTrial(trial.id)
    const current = attempts.at(-1) ?? null
    const position = current?.position ?? 0
    const challenge = plan.challenges[position] ?? (plan.challenges[0] as Challenge)
    const open = attempts.some((attempt) => OPEN_STATUSES.includes(attempt.status))
    const exhausted = current?.status === 'failed' && failuresAt(attempts, position) >= MAX_ATTEMPTS
    const prep = await this.practiceChallenge(codingLocaleOf(trial.plan.locale))
    const practice = (await this.deps.store.practiceOf(trial.id)) ?? null
    const practised = practice ? await this.deps.store.challengeOf(practice) : prep.challenge
    const working = [current, practice].find((attempt) => attempt?.status === 'running')
    const opensAt = current ? null : prepOpensAt(prep.kit, trial.plan.scheduledAt, this.deps.now())
    if (!current && !closed && !opensAt) await this.deps.store.seePrep(trial.id, this.deps.now())
    const progress = await this.deps.store.prepProgress(trial.id)
    return {
      kind: 'coding' as const,
      locale: codingLocaleOf(trial.plan.locale),
      firstName: trial.candidateName.trim().split(/\s+/)[0] ?? '',
      openingTitle: trial.openingTitle,
      expiresAt: trial.expiresAt,
      scheduledAt: trial.plan.scheduledAt ?? null,
      consented: trial.consentAt !== null,
      challenge: {
        title: challenge.title,
        brief: current ? challenge.brief : '',
        durationMinutes: plan.minutes,
      },
      set: {
        position,
        total: plan.challenges.length,
        minutes: plan.minutes,
        budgetUsd: plan.budgetUsd,
        challenges: plan.challenges.map((item, at) => challengeStep(item, at, attempts)),
      },
      available: this.enabled,
      aiOffAt: attempts.some((attempt) => LIVE_STATUSES.includes(attempt.status))
        ? null
        : (current?.aiCutAt ?? current?.submittedAt ?? current?.finishedAt ?? null),
      prep: {
        opensAt,
        howWeWork: opensAt ? '' : prep.kit.howWeWork,
        sections: opensAt ? [] : prep.kit.sections,
        read: progress?.sectionsRead ?? [],
        steps: progress?.stepsDone ?? [],
        practice: practised
          ? {
              free: isFreePractice(practised),
              minutes: prep.kit.practice.minutes,
              title: practised.title,
              brief: practice ? practised.brief : '',
              budgetUsd: practice?.budgetUsd ?? prep.kit.practice.budgetUsd,
              usedMinutes: practice?.finishedAt
                ? minutesBetween(practice.startedAt, practice.finishedAt)
                : null,
            }
          : null,
      },
      practice: practice ? attemptView(practice) : null,
      installed: working ? await this.deps.store.setupInstall(trial.id) : null,
      canPractice:
        this.enabled &&
        !closed &&
        !opensAt &&
        prep.challenge !== null &&
        !current &&
        !practice &&
        trial.consentAt !== null,
      attempt: current ? attemptView(current) : null,
      messages: working ? await this.messagesFor(working) : [],
      watching: working ? await this.watching(working.id) : [],
      workspace: working ? await this.workspaceOf(working) : null,
      canStart:
        this.enabled &&
        !closed &&
        !(practice && LIVE_STATUSES.includes(practice.status)) &&
        (!current || (current.status === 'failed' && !exhausted)),
      finished: closed || (!open && (current?.status === 'done' || exhausted)),
    }
  }

  async markPrepSection(token: string, title: string, read: boolean): Promise<string[]> {
    const trial = await this.open(token)
    await this.assertPrepOpen(trial)
    const { kit } = await this.practiceChallenge(codingLocaleOf(trial.plan.locale))
    if (!kit.sections.some((section) => section.title === title))
      throw new RecruitingError('not_found', 'section not found')
    return this.deps.store.markPrepSection(trial.id, title, read, this.deps.now())
  }

  async markPrepStep(token: string, mark: PrepMark): Promise<string[]> {
    const trial = await this.open(token)
    await this.assertPrepOpen(trial)
    return this.deps.store.markPrepStep(trial.id, mark, oppositeMark(mark), this.deps.now())
  }

  async consent(token: string): Promise<void> {
    const trial = await this.open(token)
    await this.deps.trials.setConsent(trial.id, this.deps.now())
  }

  get remoteMcp(): boolean {
    return this.deps.remoteMcp
  }

  async remoteMcpServer(session: CodingSession, name: string): Promise<RemoteMcpServer | null> {
    if (!this.deps.remoteMcp) return null
    const trial = { id: session.trialId, candidateId: session.candidateId }
    const { setup, installed } = await this.deps.store.readSetup(agentReader('coding_setup'), trial)
    if (!installed?.mcpServers.includes(name)) return null
    const server = setup.mcpServers.find((known) => known.name === name)
    return server?.kind === 'remote' ? server : null
  }

  private async setupLocked(trialId: string): Promise<boolean> {
    if ((await this.deps.store.sessionsOfTrial(trialId)).length) return true
    const practice = await this.deps.store.practiceOf(trialId)
    return practice !== undefined && LIVE_STATUSES.includes(practice.status)
  }

  async candidateSetup(token: string) {
    const trial = await this.open(token)
    const [{ setup }, kit, locked] = await Promise.all([
      this.deps.store.readSetup(agentReader('coding_setup'), trial),
      this.deps.store.prepKit(),
      this.setupLocked(trial.id),
    ])
    return { ...setupView(setup), bring: kit.bring, remoteMcp: this.remoteMcp, locked }
  }

  private async assertPrepOpen(trial: TrialSession): Promise<void> {
    if (prepOpensAt(await this.deps.store.prepKit(), trial.plan.scheduledAt, this.deps.now()))
      throw new RecruitingError('invalid_state', 'the preparation is not open yet')
  }

  async assertSetupOpen(token: string): Promise<TrialSession> {
    const trial = await this.open(token)
    await this.assertPrepOpen(trial)
    if (await this.setupLocked(trial.id)) throw new RecruitingError('invalid_state', 'the setup is locked')
    return trial
  }

  async changeSetup(
    token: string,
    part: keyof BringPolicy,
    change: (setup: CandidateSetup) => CandidateSetup,
    adding = true,
  ) {
    const trial = await this.assertSetupOpen(token)
    const { bring } = await this.deps.store.prepKit()
    if (adding && !bring[part]) throw new SetupError('turned_off')
    const setup = await this.deps.store.changeSetup(agentReader('coding_setup'), trial, (before) =>
      checkSetup(change(before)),
    )
    return { ...setupView(setup), bring, remoteMcp: this.remoteMcp, locked: false }
  }

  async start(token: string, browserKey: string | null = null): Promise<AttemptView> {
    if (!this.deps.sandbox || !this.deps.network) throw new SandboxUnavailableError()
    const trial = await this.open(token)
    if (!trial.consentAt) throw new RecruitingError('invalid_state', 'consent first')
    const plan = await this.planOf(trial)
    const attempts = await this.deps.store.sessionsOfTrial(trial.id)
    const latest = attempts.at(-1)
    if (latest && (latest.status !== 'failed' || failuresAt(attempts, latest.position) >= MAX_ATTEMPTS)) {
      throw new RecruitingError('invalid_state', 'no attempt left')
    }
    const position = latest?.position ?? 0
    const now = this.deps.now().getTime()
    const minutes =
      position === 0
        ? plan.minutes
        : Math.max(
            RETRY_FLOOR_MINUTES,
            (Date.parse(latest?.deadlineAt ?? '') - Date.parse(latest?.finishedAt ?? '')) / 60_000,
          )
    return attemptView(
      await this.launch(
        trial.id,
        plan.challenges[position] as Challenge,
        {
          position,
          deadlineAt: new Date(now + minutes * 60_000),
          extraMinutes: latest?.extraMinutes ?? 0,
        },
        {
          budgetUsd: leftOf(trial.plan.budgetUsd, attempts),
          browserKeyHash: browserKey ? browserKeyHash(browserKey) : null,
        },
      ),
    )
  }

  private async launch(
    trialId: string,
    challenge: Challenge,
    slot: { position: number; deadlineAt: Date; extraMinutes: number },
    options: { practice?: boolean; budgetUsd?: number; browserKeyHash?: string | null } = {},
  ): Promise<CodingSession> {
    if (!this.enabled) throw new SandboxUnavailableError()
    const key = newKey()
    const { personAiUsd } = await this.deps.store.prepKit()
    const session = await this.deps.store.openSession({
      trialId,
      challengeId: isFreePractice(challenge) ? null : challenge.id,
      keyHash: keyHash(key),
      budgetUsd: Math.min(options.budgetUsd ?? challenge.budgetUsd, personAiUsd),
      startedAt: this.deps.now(),
      practice: options.practice ?? false,
      browserKeyHash: options.browserKeyHash ?? null,
      ...slot,
    })
    if (!session) throw new RecruitingError('invalid_state', 'an attempt is already open')
    try {
      await this.startMain(session, challenge, key)
    } catch (error) {
      await this.fail(session, 'o ambiente não conseguiu subir', error)
      throw new SandboxUnavailableError('the sandbox did not start')
    }
    return { ...session, status: 'starting' }
  }

  private async startMain(session: CodingSession, challenge: Challenge, key: string): Promise<void> {
    const { network } = this.deps
    if (!network) throw new SandboxUnavailableError()
    const gatewayHost = new URL(network.gatewayUrl).hostname
    const proxyUrl = network.internetProxyUrl ?? network.proxyUrl
    const taskArn = await this.sandboxOf().start({
      sessionId: session.id,
      role: 'main',
      internet: Boolean(network.internetProxyUrl),
      env: {
        AGENT_TOKEN: agentToken(this.deps.agentSecret, session.id, 'main'),
        ANTHROPIC_BASE_URL: gatewayBaseUrl(network.gatewayUrl),
        ANTHROPIC_AUTH_TOKEN: key,
        ANTHROPIC_MODEL: agentModel(challenge.model),
        ANTHROPIC_SMALL_FAST_MODEL: agentModel(challenge.model),
        HTTP_PROXY: proxyUrl,
        HTTPS_PROXY: proxyUrl,
        http_proxy: proxyUrl,
        https_proxy: proxyUrl,
        NODE_USE_ENV_PROXY: '1',
        NO_PROXY: `localhost,127.0.0.1,${gatewayHost}`,
        no_proxy: `localhost,127.0.0.1,${gatewayHost}`,
      },
    })
    if (await this.deps.store.update(session.id, ['starting', 'grading'], { taskArn })) return
    await this.stopTasks({ ...session, taskArn }, ['main'])
  }

  private async practiceChallenge(
    locale: CodingLocale,
  ): Promise<{ kit: PrepKit; challenge: Challenge | null }> {
    const kit = localizedKit(await this.deps.store.prepKit(), locale)
    if (kit.practice.enabled && kit.practice.mode === 'free') return { kit, challenge: freePractice(locale) }
    const challenge =
      kit.practice.enabled && kit.practice.challengeId
        ? await this.deps.store.challenge(kit.practice.challengeId)
        : undefined
    return { kit, challenge: challenge?.status === 'active' ? challenge : null }
  }

  async startPractice(token: string, browserKey: string | null = null): Promise<AttemptView> {
    if (!this.enabled) throw new SandboxUnavailableError()
    const trial = await this.open(token)
    await this.assertPrepOpen(trial)
    if (!trial.consentAt) throw new RecruitingError('invalid_state', 'consent first')
    const { kit, challenge } = await this.practiceChallenge(codingLocaleOf(trial.plan.locale))
    if (!challenge) throw new RecruitingError('invalid_state', 'no practice offered')
    if (
      (await this.deps.store.sessionsOfTrial(trial.id)).length ||
      (await this.deps.store.practiceOf(trial.id))
    )
      throw new RecruitingError('invalid_state', 'no practice left')
    const session = await this.launch(
      trial.id,
      challenge,
      {
        position: 0,
        deadlineAt: new Date(this.deps.now().getTime() + kit.practice.minutes * 60_000),
        extraMinutes: 0,
      },
      {
        practice: true,
        budgetUsd: kit.practice.budgetUsd,
        browserKeyHash: browserKey ? browserKeyHash(browserKey) : null,
      },
    )
    return attemptView(session)
  }

  async endPractice(token: string): Promise<AttemptView> {
    const trial = await this.open(token)
    const practice = await this.deps.store.practiceOf(trial.id)
    if (!practice || !LIVE_STATUSES.includes(practice.status))
      throw new RecruitingError('invalid_state', 'no practice running')
    await this.finishPractice(practice)
    return attemptView({ ...practice, status: 'done' })
  }

  private async finishPractice(session: CodingSession): Promise<boolean> {
    await this.stopTasks(session, ['main'])
    return this.deps.store.finish(session, {
      status: 'done',
      diff: null,
      checksResult: null,
      evaluation: null,
      score: null,
      error: null,
    })
  }

  async submit(token: string): Promise<AttemptView> {
    const trial = await this.open(token)
    const attempts = await this.deps.store.sessionsOfTrial(trial.id)
    const current = attempts.at(-1)
    if (current?.status !== 'running') throw new RecruitingError('invalid_state', 'nothing to submit')
    const now = this.deps.now()
    if (!(await this.deps.store.update(current.id, ['running'], { status: 'grading', submittedAt: now })))
      throw new RecruitingError('invalid_state', 'nothing to submit')
    const graded = attemptView({ ...current, status: 'grading', submittedAt: now.toISOString() })
    const plan = await this.planOf(trial)
    const next = plan.challenges[current.position + 1]
    const left = Date.parse(current.deadlineAt) - now.getTime()
    if (!next || left < NEXT_FLOOR_MS) return graded
    return attemptView(
      await this.launch(
        trial.id,
        next,
        {
          position: current.position + 1,
          deadlineAt: new Date(current.deadlineAt),
          extraMinutes: current.extraMinutes,
        },
        {
          budgetUsd: leftOf(trial.plan.budgetUsd, attempts),
          browserKeyHash: current.browserKeyHash,
        },
      ),
    )
  }

  async running(token: string): Promise<{ session: CodingSession; agent: AgentClient }> {
    const trial = await this.open(token)
    const latest = (await this.deps.store.sessionsOfTrial(trial.id)).at(-1)
    const current = latest?.status === 'running' ? latest : await this.deps.store.practiceOf(trial.id)
    if (current?.status !== 'running' || !current.agentHost) {
      throw new RecruitingError('invalid_state', 'the attempt is not running')
    }
    if (Date.parse(current.deadlineAt) <= this.deps.now().getTime()) {
      throw new RecruitingError('invalid_state', 'the time is over')
    }
    return { session: current, agent: this.agentOf(current, 'main') }
  }

  private agentOf(session: CodingSession, role: TaskRole, host = session.agentHost): AgentClient {
    if (!host) throw new RecruitingError('invalid_state', 'no sandbox host')
    return this.deps.agents(host, agentToken(this.deps.agentSecret, session.id, role), session.id)
  }

  async poll(): Promise<number> {
    if (!this.deps.sandbox) return 0
    await this.checker.poll()
    await this.deps.store
      .clearKeys(agentReader('coding_setup'), this.deps.now())
      .catch(logFailure('coding setup keys', 'all'))
    const active = await this.deps.store.activeSessions()
    const moved = await Promise.all(
      active.map(async (session) => {
        if (this.busy.has(session.id)) return false
        this.busy.add(session.id)
        try {
          return await this.advance(session)
        } catch (error) {
          logFailure('coding attempt', session.id)(error)
          return false
        } finally {
          this.busy.delete(session.id)
        }
      }),
    )
    return moved.filter(Boolean).length
  }

  private async advance(session: CodingSession): Promise<boolean> {
    const now = this.deps.now().getTime()
    if (session.status === 'starting') return this.boot(session, now)
    if (session.status === 'running') {
      if (Date.parse(session.deadlineAt) > now) return this.keepAlive(session, now)
      if (session.practice) return this.finishPractice(session)
      return this.deps.store.update(session.id, ['running'], {
        status: 'grading',
        submittedAt: new Date(now),
      })
    }
    return this.grade(session, now)
  }

  private async keepAlive(session: CodingSession, now: number): Promise<boolean> {
    const state = await this.sandboxOf().state(session.taskArn ?? '')
    if (state.status === 'stopped') return this.restart(session, new Error(state.reason))
    if (now - (this.savedAt.get(session.id) ?? 0) >= SNAPSHOT_EVERY_MS) await this.snapshot(session, now)
    return false
  }

  private async snapshot(session: CodingSession, now: number): Promise<void> {
    this.savedAt.set(session.id, now)
    try {
      const snapshot = await this.agentOf(session, 'main').snapshot()
      if (snapshot) await this.deps.store.saveSnapshot(session, snapshot, new Date(now))
    } catch (error) {
      logFailure('coding snapshot', session.id)(error)
    }
  }

  private async restart(session: CodingSession, cause: Error): Promise<boolean> {
    const challenge = await this.deps.store.challengeOf(session)
    if (!challenge || (await this.deps.store.countEvents(session.id, 'restart')) >= MAX_RESTARTS)
      return this.fail(session, 'o ambiente parou antes do fim', cause)
    const key = newKey()
    if (!(await this.deps.store.claimRestart(session, { keyHash: keyHash(key), at: this.deps.now() })))
      return false
    logFailure('coding environment stopped', session.id)(cause)
    this.savedAt.delete(session.id)
    this.savedMinute.delete(session.id)
    await this.deps.store.addEvent(session.id, 'restart', null)
    try {
      await this.startMain(session, challenge, key)
    } catch (error) {
      return this.fail(session, 'o ambiente não conseguiu subir', error)
    }
    return true
  }

  private sandboxOf(): SandboxDriver {
    if (!this.deps.sandbox) throw new SandboxUnavailableError()
    return this.deps.sandbox
  }

  private async boot(session: CodingSession, now: number): Promise<boolean> {
    const ready = await this.prepare(session, now)
    if ('waiting' in ready) return false
    if ('failed' in ready) return this.fail(session, ready.failed, ready.error)
    return this.deps.store.update(session.id, ['starting'], {
      status: 'running',
      agentHost: ready.host,
      deadlineAt: new Date(
        this.deps.now().getTime() + Date.parse(session.deadlineAt) - Date.parse(openedAt(session)),
      ),
    })
  }

  private async prepare(session: CodingSession, now: number): Promise<Readiness> {
    const waited = now - Date.parse(openedAt(session))
    if (!session.taskArn) {
      if (waited < 60_000) return { waiting: true }
      return { failed: 'o ambiente não conseguiu subir', error: new Error('no task') }
    }
    const state = await this.sandboxOf().state(session.taskArn)
    if (state.status === 'stopped')
      return { failed: 'o ambiente não conseguiu subir', error: new Error(state.reason) }
    if (state.status === 'pending' || !(await this.agentOf(session, 'main', state.host).health())) {
      if (waited < START_TIMEOUT_MS) return { waiting: true }
      return { failed: 'o ambiente demorou demais para subir', error: new Error('start timeout') }
    }
    const challenge = await this.deps.store.challengeOf(session)
    if (!challenge) return { failed: 'o desafio não existe mais', error: new Error('challenge missing') }
    const agent = this.agentOf(session, 'main', state.host)
    const snapshot = session.restartedAt
      ? await this.deps.store.readSnapshot(agentReader('coding_restart'), session)
      : null
    if (snapshot) await agent.restore(snapshot)
    else await agent.writeFiles(candidateFiles(challenge), true)
    await this.installSetup(session, agent)
    if (challenge.setupCommand) await agent.exec(challenge.setupCommand, SETUP_TIMEOUT_MS)
    const repository = await agent.exec(snapshot ? CLEAR_GIT_LOCKS : baselineCommand, 60_000)
    if (repository.exitCode !== 0)
      return { failed: 'o ambiente não ficou pronto', error: new Error(repository.output) }
    return { host: state.host }
  }

  private async installSetup(session: CodingSession, agent: AgentClient): Promise<void> {
    const trial = { id: session.trialId, candidateId: session.candidateId }
    const [{ setup }, kit] = await Promise.all([
      this.deps.store.readSetup(agentReader('coding_setup'), trial),
      this.deps.store.prepKit(),
    ])
    const chosen = allowedSetup(setup, kit.bring)
    const mcpServers = installedServers(chosen.mcpServers, this.deps.remoteMcp)
    if (isEmptySetup({ ...chosen, mcpServers })) return this.deps.store.recordInstall(trial.id, null)
    const failed = await agent.installSetup({ ...chosen, mcpServers }).then(
      () => false,
      (error: unknown) => {
        logFailure('coding setup', session.id)(error)
        return true
      },
    )
    await this.deps.store.recordInstall(trial.id, {
      at: this.deps.now().toISOString(),
      skills: chosen.skills.map((skill) => skill.name),
      claudeMd: chosen.claudeMd !== null,
      mcpServers: mcpServers.map((server) => server.name),
      failed,
    })
  }

  private async grade(session: CodingSession, now: number): Promise<boolean> {
    const sandbox = this.sandboxOf()
    const gradingSince = Date.parse(session.submittedAt ?? session.deadlineAt)
    if (now - gradingSince > GRADING_TIMEOUT_MS) {
      return this.fail(session, 'os testes escondidos não rodaram a tempo', new Error('grading timeout'))
    }
    if (!session.checksResult) {
      const main = await this.mainForGrading(session, now)
      if (main === 'failed') return true
      if (main === 'waiting') return false
    }
    const graded = session.checksResult ? null : await this.runChecks(session, sandbox)
    if (!session.checksResult && !graded) return false
    const challenge = await this.deps.store.challengeOf(session)
    if (!challenge) return this.fail(session, 'o desafio não existe mais', new Error('challenge missing'))
    const checks = graded?.checks ?? session.checksResult ?? []
    const diff = graded?.diff ?? (await this.deps.store.readDiff(agentReader('coding_grade'), session)) ?? ''
    const aiCalls = await this.deps.store.aiCalls(agentReader('coding_grade'), session)
    const minutesUsed = Math.max(0, Math.round((gradingSince - Date.parse(session.startedAt)) / 60_000))
    const model = await this.deps.gateway.generate({
      feature: 'recruiting.coding_grade',
      system: evaluationSystem,
      prompt: evaluationPrompt({
        challenge,
        diff,
        checks,
        aiCalls,
        minutesUsed,
        spentUsd: (await this.deps.store.session(session.id))?.spentUsd ?? session.spentUsd,
      }),
      schema: evaluationSchema,
      effort: 'high',
    })
    const evaluation = toEvaluation(model, checks)
    return this.deps.store.finish(session, {
      status: 'done',
      diff,
      checksResult: checks,
      evaluation,
      score: finalScore(evaluation.aiScore, checks),
      error: null,
    })
  }

  private async mainForGrading(session: CodingSession, now: number): Promise<'ready' | 'waiting' | 'failed'> {
    if (session.agentHost) {
      const state = await this.sandboxOf().state(session.taskArn ?? '')
      if (state.status === 'stopped') {
        await this.restart(session, new Error(state.reason))
        return 'waiting'
      }
      if (!session.sealedTaskArn) await this.snapshot(session, now)
      return 'ready'
    }
    const ready = await this.prepare(session, now)
    if ('waiting' in ready) return 'waiting'
    if ('failed' in ready) {
      await this.fail(session, ready.failed, ready.error)
      return 'failed'
    }
    await this.deps.store.update(session.id, ['grading'], { agentHost: ready.host })
    return 'waiting'
  }

  private async runChecks(
    session: CodingSession,
    sandbox: SandboxDriver,
  ): Promise<{ diff: string; checks: CheckResult[] } | null> {
    if (!session.sealedTaskArn) {
      const sealedTaskArn = await sandbox.start({
        sessionId: session.id,
        role: 'sealed',
        env: { AGENT_TOKEN: agentToken(this.deps.agentSecret, session.id, 'sealed') },
      })
      await this.deps.store.update(session.id, ['grading'], { sealedTaskArn })
      return null
    }
    const sealedState = await sandbox.state(session.sealedTaskArn)
    if (sealedState.status === 'stopped') {
      await this.deps.store.update(session.id, ['grading'], { sealedTaskArn: null })
      return null
    }
    if (sealedState.status === 'pending') return null
    const sealed = this.agentOf(session, 'sealed', sealedState.host)
    if (!(await sealed.health())) return null
    const challenge = await this.deps.store.challengeOf(session)
    if (!challenge) throw new Error('challenge missing')
    const main = this.agentOf(session, 'main')
    const recording = await main.recording().catch((error: unknown) => {
      logFailure('coding recording', session.id)(error)
      return null
    })
    await this.keepAgentRecordings(session, main)
    await this.agents.keepChanges(session, main).catch(logFailure('coding agent changes', session.id))
    const changes = await changesOutside(sealed, candidateFiles(challenge), async () =>
      sealed.importWorkspace(await main.exportWorkspace()),
    )
    const diff = clip(changes, MAX_DIFF_CHARS)
    if (challenge.hiddenFiles.length) await sealed.writeFiles(challenge.hiddenFiles)
    const checks: CheckResult[] = []
    for (const check of challenge.checks) {
      const run = await sealed.exec(check.command, CHECK_TIMEOUT_MS)
      checks.push({
        name: check.name,
        passed: run.exitCode === 0,
        exitCode: run.exitCode,
        output: clip(run.output, 4_000),
        tests: hiddenCounts(run.output, run.exitCode),
      })
    }
    await this.deps.store.saveChecks(session, { diff, checksResult: checks, recording })
    await this.stopTasks(session, ['main', 'sealed'])
    return { diff, checks }
  }

  private async keepAgentRecordings(session: CodingSession, main: AgentClient): Promise<void> {
    for (const { key, hasRecording } of await this.deps.store.agents(session.id)) {
      if (hasRecording) continue
      try {
        const recording = await main.recording(key)
        if (recording) await this.deps.store.saveAgentRecording(session, key, recording)
      } catch (error) {
        logFailure('coding agent recording', session.id)(error)
      }
    }
  }

  private async stopTasks(session: CodingSession, roles: TaskRole[]): Promise<void> {
    const sandbox = this.deps.sandbox
    if (!sandbox) return
    this.savedAt.delete(session.id)
    const arns = roles.flatMap((role) => {
      const arn = role === 'main' ? session.taskArn : session.sealedTaskArn
      return arn ? [arn] : []
    })
    await Promise.all(
      arns.map((arn) =>
        sandbox.stop(arn, 'colmeia coding attempt finished').catch(logFailure('coding stop', arn)),
      ),
    )
  }

  private async fail(session: CodingSession, reason: string, error: unknown): Promise<boolean> {
    logFailure('coding attempt', session.id)(error)
    await this.stopTasks(session, ['main', 'sealed'])
    return this.deps.store.finish(session, {
      status: 'failed',
      diff: null,
      checksResult: null,
      evaluation: null,
      score: null,
      error: reason,
    })
  }

  private async attemptOf(sessionId: string): Promise<CodingSession> {
    const session = await this.deps.store.session(sessionId)
    if (!session) throw new RecruitingError('not_found', 'attempt not found')
    return session
  }

  private async liveView(session: CodingSession): Promise<LiveAttempt> {
    const trial = await this.deps.trials.sessionById(session.trialId)
    const challenge = await this.deps.store.challengeOf(session)
    return {
      ...attemptView(session),
      id: session.id,
      trialId: session.trialId,
      candidateName: trial?.candidateName ?? '',
      openingTitle: trial?.openingTitle ?? '',
      challengeTitle: challenge?.title ?? null,
      aiCutAt: session.aiCutAt,
      extraMinutes: session.extraMinutes,
      position: session.position,
      practice: session.practice,
      browserReleased: session.browserReleasedAt !== null,
    }
  }

  async board(viewerId: string): Promise<Board> {
    const { store } = this.deps
    const now = this.deps.now()
    const [sources, challenges, spentUsd, kit] = await Promise.all([
      store.boardSources(),
      store.challengeFacts(),
      this.spentThisMonth(),
      store.prepKit(),
    ])
    const rows = sources.map((source) => boardRow(source, challenges, viewerId, now))
    return {
      rows,
      sets: boardSets(rows),
      week: weekOf(rows, now),
      month: { spentUsd, limitUsd: kit.monthlyAiUsd },
    }
  }

  spentThisMonth(): Promise<number> {
    return this.deps.store.spentThisMonth(this.deps.now())
  }

  async environment(): Promise<CodingEnvironment> {
    const { store } = this.deps
    const [kit, spentUsd, sessions, lastAi] = await Promise.all([
      store.prepKit(),
      this.spentThisMonth(),
      store.activeSessions(),
      store.lastAiCall(),
    ])
    return {
      ready: this.enabled,
      open: sessions.length,
      ai: { last: lastAi, spentUsd, limitUsd: kit.monthlyAiUsd },
    }
  }

  async liveAttempts(): Promise<LiveAttempt[]> {
    return Promise.all((await this.deps.store.activeSessions()).map((session) => this.liveView(session)))
  }

  private async watching(sessionId: string): Promise<string[]> {
    const names = await Promise.all(
      this.watchers.current(sessionId).map((personId) => this.deps.funnel?.nameOf(personId)),
    )
    return names.flatMap((name) => name?.trim().split(/\s+/)[0] || [])
  }

  async canWatch(viewer: Viewer, sessionId: string): Promise<boolean> {
    return isPeopleTeam(viewer) || (await this.deps.store.interviews(sessionId, viewer.personId))
  }

  async liveFor(viewer: Viewer, sessionId: string, reader: Reader) {
    const live = await this.live(sessionId, reader, viewer.personId)
    if (!isPeopleTeam(viewer))
      return {
        ...live,
        readOnly: true,
        interviewers: [],
        traps: [],
        remarks: live.remarks.filter((remark) => remark.kind === 'message'),
      }
    const ids = live.attempt.practice ? [] : await this.deps.store.interviewersOf(live.attempt.trialId)
    const names = await Promise.all(ids.map((id) => this.deps.funnel?.nameOf(id)))
    return { ...live, readOnly: false, interviewers: names.flatMap((name) => name || []).sort() }
  }

  async live(sessionId: string, reader: Reader, viewerId?: string) {
    const session = await this.attemptOf(sessionId)
    if (viewerId && session.status === 'running') this.watchers.mark(session.id, viewerId)
    return {
      agents: await this.deps.store.agents(session.id),
      traps: (await this.deps.store.challengeOf(session))?.traps ?? [],
      attempt: await this.liveView(session),
      events: (await this.deps.store.events(session.id)).filter((event) => event.kind !== 'file_save'),
      aiCalls: await this.deps.store.aiCalls(reader, session),
      remarks: await this.remarksOf(session, reader),
      setup: await this.deps.store.setupInstall(session.trialId),
    }
  }

  async broughtSetup(sessionId: string, reader: Reader): Promise<SetupView> {
    const session = await this.attemptOf(sessionId)
    const trial = { id: session.trialId, candidateId: session.candidateId }
    return setupView((await this.deps.store.readSetup(reader, trial)).setup)
  }

  private async remarksOf(
    session: CodingSession,
    reader: Reader,
    kinds: RemarkKind[] = ['message', 'note'],
  ): Promise<RemarkView[]> {
    const remarks = await this.deps.store.remarks(reader, session, kinds)
    return Promise.all(
      remarks.map(async (remark) => ({
        ...remark,
        authorName: (await this.deps.funnel?.nameOf(remark.authorId)) ?? null,
      })),
    )
  }

  private async messagesFor(session: CodingSession) {
    const messages = await this.remarksOf(session, agentReader('coding_message'), ['message'])
    return messages.map(({ id, authorName, text, createdAt }) => ({ id, authorName, text, createdAt }))
  }

  sendMessage(sessionId: string, text: string, authorId: string): Promise<void> {
    return this.remark(sessionId, { kind: 'message', text, authorId })
  }

  addNote(sessionId: string, text: string, atSeconds: number, authorId: string): Promise<void> {
    return this.remark(sessionId, { kind: 'note', text, authorId, atSeconds })
  }

  private async remark(
    sessionId: string,
    input: { kind: RemarkKind; text: string; authorId: string; atSeconds?: number },
  ): Promise<void> {
    const session = await this.attemptOf(sessionId)
    if (session.status !== 'running') throw new RecruitingError('invalid_state', 'the attempt is not open')
    const elapsed = Math.max(
      0,
      Math.floor((this.deps.now().getTime() - Date.parse(session.startedAt)) / 1000),
    )
    await this.deps.store.addRemark(session, {
      kind: input.kind,
      text: input.text,
      authorId: input.authorId,
      atSeconds: Math.min(input.atSeconds ?? elapsed, elapsed),
    })
  }

  async extend(sessionId: string, minutes: number, actorId: string): Promise<LiveAttempt> {
    const session = await this.attemptOf(sessionId)
    if (!LIVE_STATUSES.includes(session.status))
      throw new RecruitingError('invalid_state', 'the attempt is not open')
    if (session.extraMinutes + minutes > MAX_EXTRA_MINUTES)
      throw new RecruitingError('unprocessable', 'too much extra time')
    const deadlineAt = new Date(Date.parse(session.deadlineAt) + minutes * 60_000)
    const extraMinutes = session.extraMinutes + minutes
    if (!(await this.deps.store.update(session.id, LIVE_STATUSES, { deadlineAt, extraMinutes })))
      throw new RecruitingError('invalid_state', 'the attempt is not open')
    await this.deps.store.addEvent(session.id, 'extend', actorId, { minutes })
    return this.liveView({ ...session, deadlineAt: deadlineAt.toISOString(), extraMinutes })
  }

  async cutAi(sessionId: string, actorId: string): Promise<LiveAttempt> {
    const session = await this.attemptOf(sessionId)
    if (!LIVE_STATUSES.includes(session.status))
      throw new RecruitingError('invalid_state', 'the attempt is not open')
    if (session.aiCutAt) return this.liveView(session)
    const aiCutAt = this.deps.now()
    if (!(await this.deps.store.update(session.id, LIVE_STATUSES, { aiCutAt })))
      throw new RecruitingError('invalid_state', 'the attempt is not open')
    await this.deps.store.addEvent(session.id, 'cut_ai', actorId)
    return this.liveView({ ...session, aiCutAt: aiCutAt.toISOString() })
  }

  async end(sessionId: string, actorId: string): Promise<LiveAttempt> {
    const session = await this.attemptOf(sessionId)
    const submittedAt = this.deps.now()
    if (!(await this.deps.store.update(session.id, ['running'], { status: 'grading', submittedAt })))
      throw new RecruitingError('invalid_state', 'the attempt is not running')
    await this.deps.store.addEvent(session.id, 'end', actorId)
    return this.liveView({ ...session, status: 'grading', submittedAt: submittedAt.toISOString() })
  }

  async paste(
    token: string,
    input: { source: 'editor' | 'terminal'; path: string | null; chars: number },
  ): Promise<void> {
    const { session } = await this.running(token)
    if ((await this.deps.store.countEvents(session.id, 'paste')) >= MAX_PASTES) return
    await this.deps.store.addEvent(session.id, 'paste', null, input)
  }

  private async workspaceOf(session: CodingSession) {
    const challenge = await this.deps.store.challengeOf(session)
    return {
      id: session.id,
      model: challenge?.model.replace(/^.*\//, '') ?? null,
      testCommand: challenge ? visibleCommandOf(challenge) : null,
    }
  }

  async readWorkspaceFile(token: string, path: string) {
    return this.documentIn((await this.running(token)).agent, path)
  }

  async watchedFile(sessionId: string, path: string) {
    return this.documentIn((await this.watch(sessionId)).agent, path)
  }

  private async documentIn(agent: AgentClient, path: string) {
    const file = await agent.readFile(path)
    if (!file) return null
    const meta = { path, size: file.size, mtime: file.mtime }
    if (!file.bytes) return { ...meta, content: null, tooLarge: true, binary: false }
    const binary = file.bytes.subarray(0, BINARY_PROBE).includes(0)
    return {
      ...meta,
      content: binary ? null : new TextDecoder().decode(file.bytes),
      tooLarge: false,
      binary,
    }
  }

  async candidateChanges(token: string, key = MAIN_AGENT): Promise<string> {
    const { session, agent } = await this.running(token)
    return this.changesIn(session, agent, key)
  }

  async runVisibleTests(token: string) {
    const { session, agent } = await this.running(token)
    const challenge = await this.deps.store.challengeOf(session)
    const command = challenge ? visibleCommandOf(challenge) : null
    if (!command) throw new RecruitingError('invalid_state', 'the challenge has no visible tests')
    if (this.testing.has(session.id)) throw new RecruitingError('invalid_state', 'the tests are running')
    this.testing.add(session.id)
    try {
      const run = await agent.exec(command, TEST_TIMEOUT_MS)
      const counts = testCounts(run.output, run.exitCode)
      await this.logWork(session, 'test_run', { ...counts, exitCode: run.exitCode })
      return { command, output: run.output.slice(-MAX_TEST_OUTPUT), timedOut: run.timedOut, ...counts }
    } finally {
      this.testing.delete(session.id)
    }
  }

  async workEvent(token: string, kind: 'file_open' | 'browse', data: Record<string, unknown>): Promise<void> {
    const { session } = await this.running(token)
    await this.logWork(session, kind, data)
  }

  async saveFile(token: string, path: string, content: string): Promise<void> {
    const { session, agent } = await this.running(token)
    await agent.writeFile(path, content)
    const minute = Math.floor((this.deps.now().getTime() - Date.parse(session.startedAt)) / 60_000)
    if (this.savedMinute.get(session.id) === minute) return
    this.savedMinute.set(session.id, minute)
    await this.logWork(session, 'file_save', { path })
  }

  private async logWork(
    session: CodingSession,
    kind: 'test_run' | 'file_open' | 'browse' | 'file_save',
    data: Record<string, unknown>,
  ): Promise<void> {
    if ((await this.deps.store.countEvents(session.id, kind)) >= MAX_WORK_EVENTS) return
    await this.deps.store.addEvent(session.id, kind, null, data)
  }

  async recording(sessionId: string, reader: Reader, key = MAIN_AGENT): Promise<string> {
    const session = await this.attemptOf(sessionId)
    const recording =
      key === MAIN_AGENT
        ? await this.deps.store.readRecording(reader, session)
        : await this.deps.store.readAgentRecording(reader, session, key)
    if (!recording) throw new RecruitingError('not_found', 'no recording')
    return recording
  }

  async watch(sessionId: string): Promise<{ session: CodingSession; agent: AgentClient }> {
    const session = await this.attemptOf(sessionId)
    if (session.status !== 'running' || !session.agentHost)
      throw new RecruitingError('invalid_state', 'the attempt is not running')
    return { session, agent: this.agentOf(session, 'main') }
  }

  async changes(sessionId: string, key = MAIN_AGENT): Promise<string> {
    const { session, agent } = await this.watch(sessionId)
    return this.changesIn(session, agent, key)
  }

  private async changesIn(session: CodingSession, agent: AgentClient, key: string): Promise<string> {
    return clip(await this.agents.changes(session, agent, key), MAX_DIFF_CHARS)
  }

  async liveAgents(sessionId: string): Promise<AgentView[]> {
    const { session, agent } = await this.watch(sessionId)
    return this.agents.list(session, agent)
  }

  async browser(sessionId: string) {
    const { agent } = await this.watch(sessionId)
    return agent.browser()
  }

  async deadlineOf(sessionId: string): Promise<string | null> {
    const session = await this.deps.store.session(sessionId)
    return session?.status === 'running' ? session.deadlineAt : null
  }

  async saveReview(sessionId: string, reviewerId: string, input: ReviewInput, reader: Reader) {
    const session = await this.attemptOf(sessionId)
    if (session.status !== 'done' || !session.evaluation)
      throw new RecruitingError('invalid_state', 'the attempt has no grade yet')
    const labels = new Set(session.evaluation.criteria.map((item) => item.label))
    const traps = new Set(((await this.deps.store.challengeOf(session))?.traps ?? []).map((t) => t.label))
    if (
      !input.criteria.every((item) => labels.has(item.label)) ||
      !input.traps.every((t) => traps.has(t.label))
    )
      throw new RecruitingError('unprocessable', 'unknown criterion or trap')
    await this.deps.store.saveReview(session, reviewerId, input)
    return this.reviewsOf(session, reader)
  }

  async decide(sessionId: string, viewer: Viewer, decision: CodingDecision, note: string | null) {
    const { funnel } = this.deps
    if (!funnel) throw new RecruitingError('invalid_state', 'decisions are not wired')
    const session = await this.attemptOf(sessionId)
    const trial = await this.deps.trials.sessionById(session.trialId)
    if (!trial) throw new RecruitingError('not_found', 'trial not found')
    if (!(await this.deps.store.claimDecision(session.id, decision, viewer.personId)))
      throw new RecruitingError('invalid_state', 'the attempt cannot take this decision')
    try {
      await funnel[decision](viewer, trial, note)
    } catch (error) {
      await this.deps.store.restoreDecision(session)
      throw error
    }
    const decided = await this.attemptOf(session.id)
    return { decision: decided.decision, decidedBy: decided.decidedBy, decidedAt: decided.decidedAt }
  }

  private async reviewsOf(session: CodingSession, reader: Reader) {
    const reviews = await this.deps.store.reviews(reader, session)
    const names = await Promise.all(
      reviews.map((review) => this.deps.funnel?.nameOf(review.reviewerId) ?? Promise.resolve(null)),
    )
    const averages = reviews
      .filter((review) => review.criteria.length > 0)
      .map((review) => review.criteria.reduce((sum, item) => sum + item.score, 0) / review.criteria.length)
    return {
      reviews: reviews.map((review, index) => ({ ...review, reviewerName: names[index] ?? null })),
      reviewerScore: averages.length
        ? Math.round((averages.reduce((sum, value) => sum + value, 0) / averages.length) * 10) / 10
        : null,
    }
  }

  async generateDefense(sessionId: string, reader: Reader): Promise<Defense> {
    const session = await this.attemptOf(sessionId)
    if (session.status !== 'done') throw new RecruitingError('invalid_state', 'the attempt is not graded yet')
    const challenge = await this.deps.store.challengeOf(session)
    if (!challenge) throw new RecruitingError('not_found', 'challenge not found')
    const output = await this.deps.gateway.generate({
      feature: 'recruiting.coding_defense',
      system: defenseSystem,
      prompt: defensePrompt({
        challenge,
        checks: session.checksResult ?? [],
        evaluation: session.evaluation,
        diff: (await this.deps.store.readDiff(reader, session)) ?? '',
        aiCalls: await this.deps.store.aiCalls(reader, session),
        pastes: (await this.deps.store.events(session.id)).filter((event) => event.kind === 'paste'),
      }),
      schema: defenseSchema,
      effort: 'medium',
    })
    const defense: Defense = { questions: output.questions, generatedAt: this.deps.now().toISOString() }
    await this.deps.store.saveDefense(session, defense)
    return defense
  }

  async prepReport(trialId: string, reader: Reader) {
    const trial = await this.deps.trials.sessionById(trialId)
    if (trial?.kind !== 'coding') return null
    const { kit, challenge } = await this.practiceChallenge(codingLocaleOf(trial.plan.locale))
    const progress = await this.deps.store.prepProgress(trialId)
    const session = await this.deps.store.practiceOf(trialId)
    const used = session ? await this.deps.store.challengeOf(session) : undefined
    const end =
      session && Math.min(Date.parse(session.finishedAt ?? session.deadlineAt), this.deps.now().getTime())
    return {
      sections: kit.sections.map(({ title }) => ({
        title,
        read: progress?.sectionsRead.includes(title) ?? false,
      })),
      openedAt: progress?.openedAt ?? null,
      seenAt: progress?.seenAt ?? null,
      practiceOffered: challenge !== null,
      practice:
        session && end !== undefined
          ? {
              free: used ? isFreePractice(used) : false,
              title: used?.title ?? null,
              running: LIVE_STATUSES.includes(session.status),
              minutes: Math.max(0, Math.round((end - Date.parse(session.startedAt)) / 60_000)),
              prompts: (await this.deps.store.aiCalls(reader, session)).filter(
                (call) => callKind(call) === 'person',
              ).length,
            }
          : null,
    }
  }

  async review(trialId: string, reader: Reader) {
    const attempts = await this.deps.store.sessionsOfTrial(trialId)
    return Promise.all(
      attempts.map(async (attempt) => {
        const challenge = await this.deps.store.challengeOf(attempt)
        const events = await this.deps.store.events(attempt.id)
        return {
          ...(await this.reviewsOf(attempt, reader)),
          traps: challenge?.traps ?? [],
          decision: attempt.decision,
          decidedBy: attempt.decidedBy,
          decidedAt: attempt.decidedAt,
          ...attemptView(attempt),
          id: attempt.id,
          position: attempt.position,
          challengeTitle: challenge?.title ?? null,
          hasRecording: await this.deps.store.hasRecording(attempt.id),
          agents: await this.deps.store.agents(attempt.id),
          setup: await this.deps.store.setupInstall(trialId),
          defense: await this.deps.store.readDefense(reader, attempt),
          pastes: events.filter((event) => event.kind === 'paste'),
          saves: events.filter((event) => event.kind === 'file_save').map((event) => event.createdAt),
          remarks: await this.remarksOf(attempt, reader),
          score: attempt.score,
          error: attempt.error,
          finishedAt: attempt.finishedAt,
          checks: attempt.checksResult,
          evaluation: attempt.evaluation,
          diff: await this.deps.store.readDiff(reader, attempt),
          aiCalls: await this.deps.store.aiCalls(reader, attempt),
        }
      }),
    )
  }
}

const openedAt = (session: CodingSession) => session.restartedAt ?? session.startedAt

export function attemptView(session: CodingSession): AttemptView {
  return {
    status: session.status,
    startedAt: session.startedAt,
    restartedAt: session.restartedAt,
    deadlineAt: session.deadlineAt,
    submittedAt: session.submittedAt,
    budgetUsd: session.budgetUsd,
    spentUsd: session.spentUsd,
    failed: session.status === 'failed',
    aiCut: session.aiCutAt !== null,
  }
}

const minutesBetween = (from: string, to: string) =>
  Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 60_000))

function challengeStep(challenge: Challenge, position: number, attempts: CodingSession[]) {
  const mine = attempts.filter((attempt) => attempt.position === position)
  const delivered = mine.find((attempt) => attempt.submittedAt && attempt.status !== 'failed')
  const opened = mine.some((attempt) => attempt.status !== 'failed')
  return {
    position,
    title: position === 0 || mine.length ? challenge.title : null,
    minutes: challenge.durationMinutes,
    status: delivered ? ('delivered' as const) : opened ? ('opened' as const) : ('waiting' as const),
    seconds: delivered?.submittedAt
      ? Math.max(0, Math.round((Date.parse(delivered.submittedAt) - Date.parse(delivered.startedAt)) / 1000))
      : null,
  }
}

const failuresAt = (attempts: CodingSession[], position: number) =>
  attempts.filter((attempt) => attempt.position === position && attempt.status === 'failed').length

function doneByPosition(attempts: CodingSession[]): Map<number, CodingSession> {
  const done = new Map<number, CodingSession>()
  for (const attempt of attempts) if (attempt.status === 'done') done.set(attempt.position, attempt)
  return done
}

function resultOfSet(
  parts: { attempt: CodingSession; challenge: Challenge | undefined }[],
  total: number,
): TrialResult {
  const [only] = parts
  if (total === 1 && only) return resultOf(only.attempt, only.challenge)
  const results = parts.map(({ attempt, challenge }) => ({
    title: challenge?.title ?? 'Desafio',
    ...resultOf(attempt, challenge),
  }))
  const missing = total - parts.length
  return {
    summary: [
      ...results.map((result) => result.summary),
      ...(missing > 0 ? [`${missing} de ${total} desafios ficaram sem entrega e contam zero.`] : []),
    ]
      .join(' ')
      .slice(0, 4000),
    durationSeconds: results.reduce((sum, result) => sum + result.durationSeconds, 0),
    criteria: results
      .flatMap((result) =>
        result.criteria.map((item) => ({
          label: `${result.title}: ${item.label}`.slice(0, 200),
          score: item.score,
        })),
      )
      .slice(0, 30),
    checks: results
      .flatMap((result) =>
        result.checks.map((check) => ({
          text: `${result.title}: ${check.text}`.slice(0, 400),
          passed: check.passed,
        })),
      )
      .slice(0, 30),
  }
}

function resultOf(session: CodingSession, challenge: Challenge | undefined): TrialResult {
  const evaluation = session.evaluation
  const checks = session.checksResult ?? []
  const tests = sumCounts(checks)
  const end = Date.parse(session.submittedAt ?? session.finishedAt ?? session.deadlineAt)
  return {
    summary: (evaluation
      ? `${challenge?.title ?? 'Desafio'}: ${evaluation.summary} Passou em ${tests.passed} de ${tests.total} testes escondidos.`
      : `${challenge?.title ?? 'Desafio'}: sem avaliação`
    ).slice(0, 4000),
    durationSeconds: Math.max(0, Math.round((end - Date.parse(session.startedAt)) / 1000)),
    criteria: (evaluation?.criteria ?? [])
      .map((item) => ({ label: item.label.slice(0, 200), score: item.score }))
      .concat([{ label: 'Testes escondidos', score: evaluation?.checksScore ?? 0 }])
      .slice(0, 30),
    checks: checks.slice(0, 30).map((check) => ({ text: check.name.slice(0, 400), passed: check.passed })),
  }
}
