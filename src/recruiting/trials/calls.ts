import { createHash, randomBytes } from 'node:crypto'
import type { ChatTurn, ModelGateway } from '../../agents/gateway.js'
import type { TrialKind } from '../../flows/types.js'
import { agentReader, logFailure, RecruitingError } from '../context.js'
import { type TrialOutcome, type TrialProvider, TrialUnavailableError } from '../ports.js'
import type { TrialResult } from '../types.js'
import {
  callScore,
  chatTurns,
  coachingPrompt,
  coachingSchema,
  coachingSystem,
  greetingOf,
  MIN_TRANSCRIPT_CHARS,
  PERSONA_FALLBACK_TURN,
  personaSystem,
  type Scenario,
  transcriptText,
  turnsOf,
} from './call-prompts.js'
import { deliveredOf, ExerciseRunner, type ExerciseState } from './exercise.js'
import { type CallPlans, INVITE_DAYS, MAX_STEPS } from './plan.js'
import type { TrialCall, TrialSession, TrialStore } from './store.js'
import {
  agentConfig,
  callIdOf,
  configHash,
  conversationVerdict,
  durationOf,
  MAX_CALL_SECONDS,
  sameKey,
  sessionExtraBody,
  type VoiceClient,
  type VoiceConfig,
  VoiceUnavailableError,
  voiceOf,
} from './voice.js'

export const MAX_TRIES = 2
const AGENT_SETTING = 'voice_agent'
const GIVE_UP_MS = 2 * 60 * 60 * 1000
const ABANDON_MS = 30 * 60 * 1000
export const PERSONA_FIRST_TOKEN_MS = 6_000
export const PERSONA_TURN_MS = 20_000
export const PERSONA_FALLBACK = 'Oi? Desculpa, cortou aqui. Pode repetir?'

export type BoundedTurn = {
  firstMs: number | null
  chars: number
  outcome: 'ok' | 'empty' | 'timeout' | 'error'
  error?: string
}

export async function* boundedTurn(
  open: (signal: AbortSignal) => AsyncIterable<string>,
  limits: { firstTokenMs: number; turnMs: number; fallback: string },
  report: (turn: BoundedTurn) => void,
): AsyncGenerator<string> {
  const controller = new AbortController()
  const started = performance.now()
  const turn: BoundedTurn = { firstMs: null, chars: 0, outcome: 'ok' }
  let timer: NodeJS.Timeout | undefined
  try {
    const iterator = open(controller.signal)[Symbol.asyncIterator]()
    while (true) {
      const budget = (turn.chars === 0 ? limits.firstTokenMs : limits.turnMs) - (performance.now() - started)
      const pending = iterator.next()
      pending.catch(() => undefined)
      const next = await Promise.race([
        pending,
        new Promise<'timeout'>((resolve) => {
          timer = setTimeout(() => resolve('timeout'), Math.max(0, budget))
        }),
      ])
      clearTimeout(timer)
      if (next === 'timeout') {
        turn.outcome = 'timeout'
        break
      }
      if (next.done) break
      if (!next.value) continue
      turn.firstMs ??= Math.round(performance.now() - started)
      turn.chars += next.value.length
      yield next.value
    }
  } catch (error) {
    turn.outcome = 'error'
    turn.error = (error instanceof Error ? error.message : String(error)).slice(0, 200)
  } finally {
    clearTimeout(timer)
    controller.abort()
  }
  if (turn.chars === 0) {
    if (turn.outcome === 'ok') turn.outcome = 'empty'
    yield limits.fallback
  }
  report(turn)
}

const EVER = '1970-01-01T00:00:00Z'

export type StepStatus = 'pending' | 'in_call' | 'processing' | 'retry_available' | 'done' | 'failed'

export type CallStep = {
  step: number
  scenario: Scenario
  calls: TrialCall[]
  status: StepStatus
  best: TrialCall | null
}

export const tokenHash = (token: string) => `call:${createHash('sha256').update(token).digest('hex')}`

const triesUsed = (calls: readonly TrialCall[], since: string) =>
  calls.filter((call) => call.status === 'failed' && Date.parse(call.startedAt) >= Date.parse(since)).length

export function stepsOf(scenarios: Scenario[], calls: TrialCall[], since = EVER): CallStep[] {
  return scenarios.map((scenario, index) => {
    const step = index + 1
    const mine = calls.filter((call) => call.step === step)
    const done = mine.filter((call) => call.status === 'done')
    const best = done.reduce<TrialCall | null>(
      (top, call) => (top === null || (call.score ?? -1) > (top.score ?? -1) ? call : top),
      null,
    )
    const failures = triesUsed(mine, since)
    const status: StepStatus = best
      ? 'done'
      : mine.some((call) => call.status === 'running')
        ? 'in_call'
        : mine.some((call) => call.status === 'grading')
          ? 'processing'
          : failures >= MAX_TRIES
            ? 'failed'
            : failures > 0
              ? 'retry_available'
              : 'pending'
    return { step, scenario, calls: mine, status, best }
  })
}

export function outcomeOf(steps: CallStep[], exercise: ExerciseState = null): TrialOutcome {
  if (steps.length === 0) return { status: 'pending' }
  if (steps.some((step) => step.status !== 'done' && step.status !== 'failed')) return { status: 'pending' }
  const delivered = deliveredOf(exercise)
  if (exercise && !delivered) return { status: 'pending' }
  const done = steps.filter((step) => step.best)
  if (done.length === 0) return { status: 'failed', reason: 'nenhuma ligação chegou a uma conversa' }
  const scores = [...steps.map((step) => step.best?.score ?? 0), ...(delivered ? [delivered.score ?? 0] : [])]
  const score = Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10
  const duration = done.reduce((total, step) => total + (step.best?.durationSeconds ?? 0), 0)
  const result: TrialResult = {
    summary: steps
      .map((step) => {
        const objective = step.best?.coaching?.objective
        return `${step.scenario.title}: ${objective ? `${objective.headline}. ${objective.explanation}` : 'sem conversa'}`
      })
      .concat(
        exercise && delivered
          ? [
              `${exercise.exercise.title}: resolveu ${delivered.result?.targetsDone ?? 0} de ${delivered.result?.targets ?? 0} casos e manteve ${delivered.result?.controlsKept ?? 0} de ${delivered.result?.controls ?? 0}`,
            ]
          : [],
      )
      .join('\n')
      .slice(0, 4000),
    durationSeconds: duration,
    criteria: steps
      .flatMap((step) =>
        (step.best?.coaching?.scorecard ?? []).flatMap((item) =>
          item.score === null ? [] : [{ label: item.question.slice(0, 200), score: item.score }],
        ),
      )
      .concat(delivered ? [{ label: 'Exercício de corrigir a IA', score: delivered.score ?? 0 }] : [])
      .slice(0, 30),
    checks: steps
      .map((step) => ({
        text: `${step.scenario.title}: ${step.scenario.objective}`.slice(0, 400),
        passed: step.best?.coaching?.objective.outcome === 'met',
      }))
      .concat(
        exercise && delivered
          ? [
              {
                text: `${exercise.exercise.title}: ${exercise.exercise.objective}`.slice(0, 400),
                passed: delivered.result?.targetsDone === delivered.result?.targets,
              },
            ]
          : [],
      ),
  }
  return { status: 'done', score, result }
}

function personaMessages(raw: unknown): ChatTurn[] {
  const merged: ChatTurn[] = []
  for (const turn of chatTurns(raw)) {
    const last = merged.at(-1)
    if (last?.role === turn.role) last.content = `${last.content}\n${turn.content}`
    else merged.push({ ...turn })
  }
  while (merged.at(-1)?.role === 'assistant') merged.pop()
  if (merged[0]?.role !== 'user') merged.unshift({ role: 'user', content: PERSONA_FALLBACK_TURN })
  return merged
}

export type CallsDeps = {
  store: TrialStore
  gateway: ModelGateway
  voice: { client: VoiceClient; config: VoiceConfig } | null
  plans: CallPlans
  now: () => Date
  onErased?: (session: TrialSession) => Promise<void>
}

export class CallsService {
  private agent: Promise<string> | null = null
  private readonly exercises: ExerciseRunner

  constructor(private readonly deps: CallsDeps) {
    this.exercises = new ExerciseRunner(deps.store, deps.gateway, deps.now)
  }

  provider(fallback: TrialProvider): TrialProvider {
    return {
      invite: async (input) => {
        if (input.kind !== 'sales_call') return fallback.invite(input)
        if (!this.deps.voice) throw new TrialUnavailableError(input.kind)
        const plan = await this.deps.plans.get(input.openingId)
        const token = randomBytes(24).toString('base64url')
        return {
          externalId: tokenHash(token),
          link: `${this.deps.voice.config.baseUrl}/public/trial/${token}`,
          expiresAt: new Date(
            this.deps.now().getTime() + (plan?.inviteDays ?? INVITE_DAYS) * 24 * 60 * 60 * 1000,
          ).toISOString(),
        }
      },
      outcome: async (kind: TrialKind, externalId: string) => {
        if (kind !== 'sales_call') return fallback.outcome(kind, externalId)
        const session = await this.deps.store.sessionByExternalId(externalId)
        if (!session) return { status: 'failed', reason: 'a prova não foi encontrada' }
        if (!session.plan.scenarioIds) return { status: 'pending' }
        return outcomeOf(await this.steps(session), await this.exercises.state(session))
      },
    }
  }

  private async open(token: string): Promise<TrialSession> {
    const session = await this.deps.store.sessionByExternalId(tokenHash(token))
    if (
      session?.kind !== 'sales_call' ||
      session.status !== 'invited' ||
      Date.parse(session.expiresAt) <= this.deps.now().getTime()
    ) {
      throw new RecruitingError('not_found', 'trial not found')
    }
    return session
  }

  private async scenariosOf(session: TrialSession): Promise<Scenario[]> {
    const planned = session.plan.scenarioIds
    if (planned) return this.deps.store.scenarios(planned)
    const plan = await this.deps.plans.get(session.openingId)
    const chosen = plan
      ? await this.deps.store.scenarios(plan.scenarioIds)
      : (await this.deps.store.listScenarios()).slice(0, MAX_STEPS)
    if (chosen.length === 0) throw new RecruitingError('invalid_state', 'no call scenarios')
    const exerciseId = plan ? plan.exerciseId : ((await this.deps.store.listExercises())[0]?.id ?? null)
    session.plan = { scenarioIds: chosen.map((s) => s.id), exerciseId, pitch: plan?.pitch ?? null }
    await this.deps.store.setPlan(session.id, session.plan)
    return chosen
  }

  private async steps(session: TrialSession): Promise<CallStep[]> {
    const [scenarios, calls] = await Promise.all([
      this.scenariosOf(session),
      this.deps.store.calls(session.id),
    ])
    return stepsOf(scenarios, calls, session.invitedAt)
  }

  async overview(token: string) {
    const session = await this.open(token)
    const steps = await this.steps(session)
    const exercise = await this.exercises.state(session)
    return {
      firstName: session.candidateName.trim().split(/\s+/)[0] ?? '',
      openingTitle: session.openingTitle,
      pitch: session.plan.pitch ?? null,
      expiresAt: session.expiresAt,
      consented: session.consentAt !== null,
      maxCallSeconds: MAX_CALL_SECONDS,
      finished: outcomeOf(steps, exercise).status !== 'pending',
      exercise: this.exercises.view(exercise),
      steps: steps.map((step) => ({
        step: step.step,
        title: step.scenario.title,
        personaName: step.scenario.personaName,
        personaRole: step.scenario.personaRole,
        schoolName: step.scenario.schoolName,
        briefing: step.scenario.briefing,
        objective: step.scenario.objective,
        estimatedMinutes: step.scenario.estimatedMinutes,
        status: step.status,
        triesLeft: step.best ? 0 : MAX_TRIES - triesUsed(step.calls, session.invitedAt),
        durationSeconds: step.best?.durationSeconds ?? step.calls.at(-1)?.durationSeconds ?? null,
      })),
    }
  }

  async consent(token: string): Promise<void> {
    const session = await this.open(token)
    await this.deps.store.setConsent(session.id, this.deps.now())
  }

  private async known(token: string): Promise<TrialSession> {
    const session = await this.deps.store.sessionByExternalId(tokenHash(token))
    if (session?.kind !== 'sales_call' || Date.parse(session.expiresAt) <= this.deps.now().getTime()) {
      throw new RecruitingError('not_found', 'trial not found')
    }
    return session
  }

  async storedData(token: string): Promise<{ stored: boolean }> {
    const session = await this.known(token)
    return { stored: await this.deps.store.hasTrialData(session.id) }
  }

  async erase(token: string): Promise<void> {
    const session = await this.known(token)
    const calls = await this.deps.store.calls(session.id)
    if (calls.some((call) => call.status === 'running')) {
      throw new RecruitingError('invalid_state', 'a call is running')
    }
    const conversations = calls.flatMap((call) => call.conversationId ?? [])
    if (conversations.length > 0) {
      const voice = this.deps.voice
      if (!voice) throw new VoiceUnavailableError()
      await Promise.all(conversations.map((id) => voice.client.deleteConversation(id)))
    }
    const erased = await this.deps.store.eraseTrial(session, this.deps.now())
    if (!erased) throw new RecruitingError('invalid_state', 'the trial changed while it was erased')
    await this.deps.onErased?.(session)
  }

  private ensureAgent(voice: NonNullable<CallsDeps['voice']>): Promise<string> {
    this.agent ??= this.syncAgent(voice).catch((error) => {
      this.agent = null
      throw error
    })
    return this.agent
  }

  private async syncAgent({ client, config }: NonNullable<CallsDeps['voice']>): Promise<string> {
    const secretId = await client.ensureSecret(config.llmKey)
    const body = agentConfig({ llmUrl: `${config.baseUrl}/hooks/recruiting/voice/llm`, secretId })
    const hash = configHash(body)
    const saved = await this.deps.store.setting<{ agentId: string; hash: string }>(AGENT_SETTING)
    if (saved && (await client.agentExists(saved.agentId))) {
      if (saved.hash !== hash) {
        await client.updateAgent(saved.agentId, body)
        await this.deps.store.saveSetting(AGENT_SETTING, { agentId: saved.agentId, hash })
      }
      return saved.agentId
    }
    const agentId = await client.createAgent(body)
    await this.deps.store.saveSetting(AGENT_SETTING, { agentId, hash })
    return agentId
  }

  async startCall(token: string, step: number) {
    const voice = this.deps.voice
    if (!voice) throw new VoiceUnavailableError()
    const session = await this.open(token)
    if (!session.consentAt) throw new RecruitingError('invalid_state', 'consent first')
    const steps = await this.steps(session)
    const current = steps.find((s) => s.step === step)
    if (!current) throw new RecruitingError('not_found', 'step not found')
    if (steps.some((s) => s.status === 'in_call'))
      throw new RecruitingError('invalid_state', 'a call is running')
    const agentId = await this.ensureAgent(voice)
    const call = await this.deps.store.startCall({
      trialId: session.id,
      step,
      scenarioId: current.scenario.id,
      at: this.deps.now(),
      canStart: (calls) => {
        const state = stepsOf(
          [current.scenario],
          calls.map((c) => ({ ...c, step: 1 })),
          session.invitedAt,
        )[0]
        return state?.status === 'pending' || state?.status === 'retry_available'
      },
    })
    if (!call) throw new RecruitingError('invalid_state', 'step not available')
    try {
      const signedUrl = await voice.client.signedUrl(agentId)
      return {
        callId: call.id,
        signedUrl,
        maxCallSeconds: MAX_CALL_SECONDS,
        overrides: {
          agent: { firstMessage: greetingOf(current.scenario) },
          tts: { voiceId: voiceOf(current.scenario.voiceId) },
        },
        customLlmExtraBody: sessionExtraBody(call.id),
      }
    } catch (error) {
      await this.deps.store.dropCall(call.id)
      throw error
    }
  }

  async finishCall(token: string, step: number, input: { callId: string; conversationId: string | null }) {
    const session = await this.open(token)
    const call = await this.deps.store.call(input.callId)
    if (!call || call.trialId !== session.id || call.step !== step) {
      throw new RecruitingError('not_found', 'call not found')
    }
    if (call.status !== 'running') return { status: call.status }
    if (!input.conversationId) {
      await this.deps.store.failCall({ id: call.id, error: 'not_connected', at: this.deps.now() })
      return { status: 'failed' as const }
    }
    if (await this.deps.store.conversationTaken(input.conversationId, call.id)) {
      throw new RecruitingError('invalid_input', 'conversation already used')
    }
    await this.deps.store.finishCall(call.id, input.conversationId, this.deps.now())
    return { status: 'grading' as const }
  }

  async *personaTurn(
    authorization: string | undefined,
    body: Record<string, unknown>,
  ): AsyncGenerator<string> {
    const voice = this.deps.voice
    if (!voice || !sameKey(voice.config.llmKey, authorization)) {
      throw new RecruitingError('forbidden', 'invalid persona key')
    }
    const callId = callIdOf(body)
    const call = callId ? await this.deps.store.call(callId) : undefined
    if (call?.status !== 'running') throw new RecruitingError('not_found', 'call not running')
    const [scenario] = await this.deps.store.scenarios([call.scenarioId])
    if (!scenario) throw new RecruitingError('not_found', 'scenario not found')
    await this.deps.store.noteTurn(call.id, this.deps.now())
    const messages = personaMessages(body.messages)
    yield* boundedTurn(
      (signal) =>
        this.deps.gateway.stream({
          feature: 'recruiting.persona',
          system: personaSystem(scenario),
          messages,
          maxTokens: 300,
          signal,
        }),
      { firstTokenMs: PERSONA_FIRST_TOKEN_MS, turnMs: PERSONA_TURN_MS, fallback: PERSONA_FALLBACK },
      (turn) => {
        const line = JSON.stringify({
          event: 'recruiting persona turn',
          call: call.id,
          turns: messages.length,
          ...turn,
        })
        if (turn.outcome === 'ok') console.info(line)
        else console.warn(line)
      },
    )
  }

  async submitTest(token: string, content: string) {
    const session = await this.open(token)
    if (!session.consentAt) throw new RecruitingError('invalid_state', 'consent first')
    await this.steps(session)
    const test = await this.exercises.submit(session, content)
    return { testNo: test.testNo, status: test.status }
  }

  async deliverTest(token: string, testNo: number) {
    const session = await this.open(token)
    await this.exercises.deliver(session, testNo)
    return { delivered: testNo }
  }

  async runTests(limit = 2): Promise<number> {
    let ran = 0
    while (ran < limit && (await this.exercises.runNext())) ran += 1
    return ran
  }

  async poll(): Promise<number> {
    const now = this.deps.now().getTime()
    await this.deps.store.closeAbandoned(new Date(now - ABANDON_MS), new Date(now))
    if (!this.deps.voice) return 0
    let graded = 0
    for (const call of await this.deps.store.callsToGrade(new Date(now))) {
      const done = await this.grade(call).catch((error) => {
        logFailure('call grading', call.id)(error)
        return false
      })
      if (done) graded += 1
    }
    return graded
  }

  private async grade(call: TrialCall): Promise<boolean> {
    const fail = (error: string, durationSeconds: number | null = null) =>
      this.deps.store.failCall({ id: call.id, error, at: this.deps.now(), durationSeconds })
    const voice = this.deps.voice
    if (!voice || !call.conversationId) return false
    const session = await this.deps.store.sessionById(call.trialId)
    const [scenario] = await this.deps.store.scenarios([call.scenarioId])
    if (!session || !scenario) {
      await fail('missing_scenario')
      return true
    }
    const tooOld = this.deps.now().getTime() - Date.parse(call.finishedAt ?? call.startedAt) > GIVE_UP_MS
    const conversation = await voice.client.conversation(call.conversationId)
    if (!conversation) {
      if (tooOld) await fail('conversation_missing')
      return tooOld
    }
    const verdict = conversationVerdict(conversation, {
      agentId: await this.ensureAgent(voice),
      callId: call.id,
    })
    if (verdict === 'pending') {
      if (tooOld) await fail('conversation_pending')
      return tooOld
    }
    const durationSeconds = durationOf(conversation)
    if (verdict !== 'ready') {
      await fail(verdict === 'mismatch' ? 'conversation_mismatch' : 'provider_failed')
      return true
    }
    const transcript = transcriptText(turnsOf(conversation.transcript))
    if (transcript.length < MIN_TRANSCRIPT_CHARS) {
      await fail('too_short', durationSeconds)
      return true
    }
    const coaching = await this.deps.gateway.generate({
      feature: 'recruiting.call_coaching',
      system: coachingSystem(scenario),
      prompt: coachingPrompt({ durationSeconds, transcript }),
      schema: coachingSchema,
      effort: 'medium',
    })
    await this.deps.store.gradeCall(
      { id: call.id, candidateId: session.candidateId },
      { transcript, coaching, score: callScore(coaching), durationSeconds },
    )
    return true
  }

  async review(trialId: string, reader = agentReader('trial_review')) {
    const session = await this.deps.store.sessionById(trialId)
    if (!session) return undefined
    const steps = await this.steps(session)
    const callIds = steps.flatMap((step) => step.calls.map((call) => call.id))
    const transcripts = await this.deps.store.readTranscripts(reader, session.candidateId, callIds)
    return steps.map((step) => ({
      step: step.step,
      title: step.scenario.title,
      status: step.status,
      calls: step.calls.map((call) => ({ ...call, transcript: transcripts.get(call.id) ?? null })),
    }))
  }

  async reviewExercise(trialId: string, reader = agentReader('trial_review')) {
    const session = await this.deps.store.sessionById(trialId)
    return session ? this.exercises.review(session, reader) : null
  }

  async audio(trialId: string, callId: string): Promise<Response | null> {
    const call = await this.deps.store.call(callId)
    if (!this.deps.voice || !call || call.trialId !== trialId || !call.conversationId) return null
    return this.deps.voice.client.audio(call.conversationId)
  }
}
