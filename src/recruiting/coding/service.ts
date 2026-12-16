import { createHash, randomBytes } from 'node:crypto'
import type { ModelGateway } from '../../agents/gateway.js'
import type { Viewer } from '../../core/types.js'
import type { TrialKind } from '../../flows/types.js'
import type { Reader } from '../../security/audit.js'
import { agentReader, logFailure, RecruitingError } from '../context.js'
import type { TrialOutcome, TrialProvider } from '../ports.js'
import type { TrialSession, TrialStore } from '../trials/store.js'
import type { TrialResult } from '../types.js'
import type { AgentClient, AgentFactory } from './agent.js'
import type { Challenge } from './challenge.js'
import { ChallengeChecker } from './checking.js'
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
import { agentToken, type SandboxDriver, SandboxUnavailableError, type TaskRole } from './sandbox.js'
import type { CheckResult, CodingDecision, CodingSession, CodingStore, ReviewInput } from './store.js'

export const CODING_INVITE_DAYS = 7
export const MAX_ATTEMPTS = 2
const START_TIMEOUT_MS = 10 * 60_000
const GRADING_TIMEOUT_MS = 20 * 60_000
const SETUP_TIMEOUT_MS = 8 * 60_000
const CHECK_TIMEOUT_MS = 5 * 60_000
export const MAX_EXTRA_MINUTES = 240
export const LONG_PASTE_CHARS = 40
const MAX_PASTES = 500
const LIVE_STATUSES: CodingSession['status'][] = ['starting', 'running']
const CODING_PREFIX = 'c_'
const IGNORED = [
  'node_modules/',
  '.venv/',
  'venv/',
  '__pycache__/',
  '.pytest_cache/',
  '.next/',
  '.cache/',
  'dist/',
]

export const codingTokenHash = (token: string) => `coding:${createHash('sha256').update(token).digest('hex')}`
export const isCodingToken = (token: string) => token.startsWith(CODING_PREFIX)

const baselineCommand = [
  'git init -q',
  `printf '%s\\n' ${IGNORED.map((entry) => `'${entry}'`).join(' ')} >> .git/info/exclude`,
  'git add -A',
  'git commit -qm "Ponto de partida" --allow-empty',
  'git tag colmeia-start',
].join(' && ')

const DIFF_COMMAND =
  'git add -A >/dev/null 2>&1; git diff --cached --stat colmeia-start; echo; git diff --cached colmeia-start'

const CHANGES_COMMAND = [
  'index=$(mktemp)',
  'cp .git/index "$index" 2>/dev/null',
  'GIT_INDEX_FILE="$index" git add -A >/dev/null 2>&1',
  'GIT_INDEX_FILE="$index" git diff --cached --stat colmeia-start',
  'echo',
  'GIT_INDEX_FILE="$index" git diff --cached colmeia-start',
  'rm -f "$index"',
].join('; ')

export function gatewayBaseUrl(gatewayUrl: string): string {
  const url = new URL(gatewayUrl)
  return url.pathname === '/' ? `${url.origin}/hooks/recruiting/sandbox` : gatewayUrl.replace(/\/+$/, '')
}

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
  network: { proxyUrl: string; gatewayUrl: string } | null
  agentSecret: string
  agents: AgentFactory
  baseUrl: string
  now: () => Date
  funnel?: CodingFunnel
}

export type AttemptView = {
  status: CodingSession['status']
  startedAt: string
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
  extraMinutes: number
}

export class CodingService {
  private readonly busy = new Set<string>()

  readonly checker: ChallengeChecker

  constructor(private readonly deps: CodingDeps) {
    this.checker = new ChallengeChecker(deps)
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
    const done = attempts.find((attempt) => attempt.status === 'done')
    if (done) {
      const challenge = await this.deps.store.challenge(done.challengeId)
      return { status: 'done', score: done.score ?? 0, result: resultOf(done, challenge) }
    }
    if (attempts.filter((attempt) => attempt.status === 'failed').length >= MAX_ATTEMPTS) {
      return { status: 'failed', reason: attempts.at(-1)?.error ?? 'a entrevista de código não terminou' }
    }
    return { status: 'pending' }
  }

  private async open(token: string): Promise<TrialSession> {
    const trial = isCodingToken(token)
      ? await this.deps.trials.sessionByExternalId(codingTokenHash(token))
      : undefined
    if (
      trial?.kind !== 'coding' ||
      trial.status !== 'invited' ||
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
    const [chosen] = await this.deps.store.listChallenges()
    if (!chosen) throw new RecruitingError('invalid_state', 'no coding challenge')
    trial.plan = { ...trial.plan, challengeId: chosen.id }
    await this.deps.trials.setPlan(trial.id, trial.plan)
    return chosen
  }

  async overview(token: string) {
    const trial = await this.open(token)
    const challenge = await this.challengeOf(trial)
    const attempts = await this.deps.store.sessionsOfTrial(trial.id)
    const current = attempts.at(-1) ?? null
    const failures = attempts.filter((attempt) => attempt.status === 'failed').length
    return {
      kind: 'coding' as const,
      firstName: trial.candidateName.trim().split(/\s+/)[0] ?? '',
      openingTitle: trial.openingTitle,
      expiresAt: trial.expiresAt,
      consented: trial.consentAt !== null,
      challenge: {
        title: challenge.title,
        brief: challenge.brief,
        durationMinutes: challenge.durationMinutes,
      },
      attempt: current ? attemptView(current) : null,
      canStart: this.enabled && !attempts.some((a) => a.status !== 'failed') && failures < MAX_ATTEMPTS,
      finished: attempts.some((a) => a.status === 'done') || failures >= MAX_ATTEMPTS,
    }
  }

  async consent(token: string): Promise<void> {
    const trial = await this.open(token)
    await this.deps.trials.setConsent(trial.id, this.deps.now())
  }

  async start(token: string): Promise<AttemptView> {
    const { sandbox, network } = this.deps
    if (!sandbox || !network) throw new SandboxUnavailableError()
    const trial = await this.open(token)
    if (!trial.consentAt) throw new RecruitingError('invalid_state', 'consent first')
    const challenge = await this.challengeOf(trial)
    const attempts = await this.deps.store.sessionsOfTrial(trial.id)
    if (attempts.some((a) => a.status !== 'failed') || attempts.length >= MAX_ATTEMPTS) {
      throw new RecruitingError('invalid_state', 'no attempt left')
    }
    const key = `sk-colmeia-${randomBytes(24).toString('base64url')}`
    const session = await this.deps.store.openSession({
      trialId: trial.id,
      challengeId: challenge.id,
      keyHash: keyHash(key),
      budgetUsd: challenge.budgetUsd,
      startedAt: this.deps.now(),
      deadlineAt: new Date(this.deps.now().getTime() + challenge.durationMinutes * 60_000),
    })
    if (!session) throw new RecruitingError('invalid_state', 'an attempt is already open')
    const gatewayHost = new URL(network.gatewayUrl).hostname
    try {
      const taskArn = await sandbox.start({
        sessionId: session.id,
        role: 'main',
        env: {
          AGENT_TOKEN: agentToken(this.deps.agentSecret, session.id, 'main'),
          ANTHROPIC_BASE_URL: gatewayBaseUrl(network.gatewayUrl),
          ANTHROPIC_AUTH_TOKEN: key,
          HTTP_PROXY: network.proxyUrl,
          HTTPS_PROXY: network.proxyUrl,
          http_proxy: network.proxyUrl,
          https_proxy: network.proxyUrl,
          NO_PROXY: `localhost,127.0.0.1,${gatewayHost}`,
          no_proxy: `localhost,127.0.0.1,${gatewayHost}`,
        },
      })
      await this.deps.store.update(session.id, ['starting'], { taskArn })
    } catch (error) {
      await this.fail(session, 'o ambiente não conseguiu subir', error)
      throw new SandboxUnavailableError('the sandbox did not start')
    }
    return attemptView({ ...session, status: 'starting' })
  }

  async submit(token: string): Promise<AttemptView> {
    const trial = await this.open(token)
    const current = (await this.deps.store.sessionsOfTrial(trial.id)).at(-1)
    if (current?.status !== 'running') throw new RecruitingError('invalid_state', 'nothing to submit')
    await this.deps.store.update(current.id, ['running'], { status: 'grading', submittedAt: this.deps.now() })
    return attemptView({ ...current, status: 'grading', submittedAt: this.deps.now().toISOString() })
  }

  async running(token: string): Promise<{ session: CodingSession; agent: AgentClient }> {
    const trial = await this.open(token)
    const current = (await this.deps.store.sessionsOfTrial(trial.id)).at(-1)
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
    return this.deps.agents(host, agentToken(this.deps.agentSecret, session.id, role))
  }

  async poll(): Promise<number> {
    if (!this.deps.sandbox) return 0
    await this.checker.poll()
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
      if (Date.parse(session.deadlineAt) > now) {
        const state = await this.sandboxOf().state(session.taskArn ?? '')
        if (state.status !== 'stopped') return false
        return this.fail(session, 'o ambiente parou antes do fim', new Error(state.reason))
      }
      return this.deps.store.update(session.id, ['running'], {
        status: 'grading',
        submittedAt: new Date(now),
      })
    }
    return this.grade(session, now)
  }

  private sandboxOf(): SandboxDriver {
    if (!this.deps.sandbox) throw new SandboxUnavailableError()
    return this.deps.sandbox
  }

  private async boot(session: CodingSession, now: number): Promise<boolean> {
    if (!session.taskArn) {
      if (now - Date.parse(session.startedAt) < 60_000) return false
      return this.fail(session, 'o ambiente não conseguiu subir', new Error('no task'))
    }
    const state = await this.sandboxOf().state(session.taskArn)
    if (state.status === 'stopped')
      return this.fail(session, 'o ambiente não conseguiu subir', new Error(state.reason))
    if (state.status === 'pending' || !(await this.agentOf(session, 'main', state.host).health())) {
      if (now - Date.parse(session.startedAt) < START_TIMEOUT_MS) return false
      return this.fail(session, 'o ambiente demorou demais para subir', new Error('start timeout'))
    }
    const challenge = await this.deps.store.challenge(session.challengeId)
    if (!challenge) return this.fail(session, 'o desafio não existe mais', new Error('challenge missing'))
    const agent = this.agentOf(session, 'main', state.host)
    await agent.writeFiles(challenge.starterFiles, true)
    if (challenge.setupCommand) await agent.exec(challenge.setupCommand, SETUP_TIMEOUT_MS)
    const baseline = await agent.exec(baselineCommand, 60_000)
    if (baseline.exitCode !== 0)
      return this.fail(session, 'o ambiente não ficou pronto', new Error(baseline.output))
    return this.deps.store.update(session.id, ['starting'], {
      status: 'running',
      agentHost: state.host,
      deadlineAt: new Date(
        this.deps.now().getTime() + (challenge.durationMinutes + session.extraMinutes) * 60_000,
      ),
    })
  }

  private async grade(session: CodingSession, now: number): Promise<boolean> {
    const sandbox = this.sandboxOf()
    const gradingSince = Date.parse(session.submittedAt ?? session.deadlineAt)
    if (now - gradingSince > GRADING_TIMEOUT_MS) {
      return this.fail(session, 'os testes escondidos não rodaram a tempo', new Error('grading timeout'))
    }
    const graded = session.checksResult ? null : await this.runChecks(session, sandbox)
    if (!session.checksResult && !graded) return false
    const challenge = await this.deps.store.challenge(session.challengeId)
    if (!challenge) return this.fail(session, 'o desafio não existe mais', new Error('challenge missing'))
    const checks = graded?.checks ?? session.checksResult ?? []
    const diff = graded?.diff ?? (await this.deps.store.readDiff(agentReader('coding_grade'), session)) ?? ''
    const aiCalls = await this.deps.store.aiCalls(agentReader('coding_grade'), session)
    const readyAt = Date.parse(session.deadlineAt) - challenge.durationMinutes * 60_000
    const minutesUsed = Math.max(0, Math.round((gradingSince - readyAt) / 60_000))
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
    const challenge = await this.deps.store.challenge(session.challengeId)
    if (!challenge) throw new Error('challenge missing')
    const main = this.agentOf(session, 'main')
    const diffRun = await main.exec(DIFF_COMMAND, 120_000)
    const diff = clip(diffRun.output, MAX_DIFF_CHARS)
    const recording = await main.recording().catch((error: unknown) => {
      logFailure('coding recording', session.id)(error)
      return null
    })
    await sealed.importWorkspace(await main.exportWorkspace())
    if (challenge.hiddenFiles.length) await sealed.writeFiles(challenge.hiddenFiles)
    const checks: CheckResult[] = []
    for (const check of challenge.checks) {
      const run = await sealed.exec(check.command, CHECK_TIMEOUT_MS)
      checks.push({
        name: check.name,
        passed: run.exitCode === 0,
        exitCode: run.exitCode,
        output: clip(run.output, 4_000),
      })
    }
    await this.deps.store.saveChecks(session, { diff, checksResult: checks, recording })
    await this.stopTasks(session, ['main', 'sealed'])
    return { diff, checks }
  }

  private async stopTasks(session: CodingSession, roles: TaskRole[]): Promise<void> {
    const sandbox = this.deps.sandbox
    if (!sandbox) return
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
    const challenge = await this.deps.store.challenge(session.challengeId)
    return {
      ...attemptView(session),
      id: session.id,
      trialId: session.trialId,
      candidateName: trial?.candidateName ?? '',
      openingTitle: trial?.openingTitle ?? '',
      challengeTitle: challenge?.title ?? null,
      aiCutAt: session.aiCutAt,
      extraMinutes: session.extraMinutes,
    }
  }

  async liveAttempts(): Promise<LiveAttempt[]> {
    return Promise.all((await this.deps.store.activeSessions()).map((session) => this.liveView(session)))
  }

  async live(sessionId: string, reader: Reader) {
    const session = await this.attemptOf(sessionId)
    return {
      attempt: await this.liveView(session),
      events: await this.deps.store.events(session.id),
      aiCalls: await this.deps.store.aiCalls(reader, session),
    }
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

  async recording(sessionId: string, reader: Reader): Promise<string> {
    const session = await this.attemptOf(sessionId)
    const recording = await this.deps.store.readRecording(reader, session)
    if (!recording) throw new RecruitingError('not_found', 'no recording')
    return recording
  }

  async watch(sessionId: string): Promise<{ session: CodingSession; agent: AgentClient }> {
    const session = await this.attemptOf(sessionId)
    if (session.status !== 'running' || !session.agentHost)
      throw new RecruitingError('invalid_state', 'the attempt is not running')
    return { session, agent: this.agentOf(session, 'main') }
  }

  async changes(sessionId: string): Promise<string> {
    const { agent } = await this.watch(sessionId)
    const run = await agent.exec(CHANGES_COMMAND, 60_000)
    return clip(run.output, MAX_DIFF_CHARS)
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
    const traps = new Set(
      ((await this.deps.store.challenge(session.challengeId))?.traps ?? []).map((t) => t.label),
    )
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

  async review(trialId: string, reader: Reader) {
    const attempts = await this.deps.store.sessionsOfTrial(trialId)
    return Promise.all(
      attempts.map(async (attempt) => {
        const challenge = await this.deps.store.challenge(attempt.challengeId)
        return {
          ...(await this.reviewsOf(attempt, reader)),
          traps: challenge?.traps ?? [],
          decision: attempt.decision,
          decidedBy: attempt.decidedBy,
          decidedAt: attempt.decidedAt,
          ...attemptView(attempt),
          id: attempt.id,
          challengeTitle: challenge?.title ?? null,
          hasRecording: await this.deps.store.hasRecording(attempt.id),
          pastes: (await this.deps.store.events(attempt.id)).filter((event) => event.kind === 'paste'),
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

export function attemptView(session: CodingSession): AttemptView {
  return {
    status: session.status,
    startedAt: session.startedAt,
    deadlineAt: session.deadlineAt,
    submittedAt: session.submittedAt,
    budgetUsd: session.budgetUsd,
    spentUsd: session.spentUsd,
    failed: session.status === 'failed',
    aiCut: session.aiCutAt !== null,
  }
}

function resultOf(session: CodingSession, challenge: Challenge | undefined): TrialResult {
  const evaluation = session.evaluation
  const checks = session.checksResult ?? []
  const end = Date.parse(session.submittedAt ?? session.finishedAt ?? session.deadlineAt)
  return {
    summary: (evaluation
      ? `${challenge?.title ?? 'Desafio'}: ${evaluation.summary} Passou em ${checks.filter((c) => c.passed).length} de ${checks.length} testes escondidos.`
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
