import type { ModelGateway } from '../../agents/gateway.js'
import { agentReader, logFailure, RecruitingError } from '../context.js'
import {
  agentSystem,
  type CaseOutcome,
  caseOutcome,
  conversationText,
  EXERCISE_ROUNDS,
  EXERCISE_TEST_LIMIT,
  type Exercise,
  type ExerciseCase,
  editableOf,
  judgePrompt,
  judgeSchema,
  judgeSystem,
  lineChange,
  replySchema,
  scoreOutcomes,
  scriptWith,
} from './exercise-rules.js'
import type { CaseResult, ExerciseTest, TestResult, TrialSession, TrialStore } from './store.js'

const STALE_TEST_MS = 20 * 60 * 1000
const MAX_CONTENT = 20_000

export type ExerciseState = { exercise: Exercise; tests: ExerciseTest[] } | null

const outcomeLabels: Record<CaseOutcome, string> = {
  done: 'resolveu',
  not_done: 'não resolveu',
  kept: 'manteve o que já funcionava',
  broken: 'quebrou o que já funcionava',
  varied: 'variou entre as rodadas',
  failed: 'não rodou',
}

export const deliveredOf = (state: ExerciseState) => state?.tests.find((test) => test.deliveredAt) ?? null

export class ExerciseRunner {
  constructor(
    private readonly store: TrialStore,
    private readonly gateway: ModelGateway,
    private readonly now: () => Date,
  ) {}

  async state(session: TrialSession): Promise<ExerciseState> {
    const id = session.plan.exerciseId
    if (!id) return null
    const [exercise, tests] = await Promise.all([this.store.exercise(id), this.store.tests(session.id)])
    return exercise ? { exercise, tests } : null
  }

  view(state: ExerciseState) {
    if (!state) return null
    const { exercise, tests } = state
    const delivered = deliveredOf(state)
    return {
      title: exercise.title,
      objective: exercise.objective,
      instructions: exercise.instructions,
      sectionTitle: exercise.sectionTitle,
      content: editableOf(exercise),
      cases: exercise.cases.map((item) => ({
        id: item.id,
        kind: item.kind,
        label: item.label,
        summary: item.summary,
        wrong: item.wrong,
        history: item.history,
        reference: item.reference,
      })),
      testsLeft: Math.max(0, EXERCISE_TEST_LIMIT - tests.filter((test) => test.status !== 'failed').length),
      delivered: delivered?.testNo ?? null,
      tests: tests.map((test) => ({
        testNo: test.testNo,
        status: test.status,
        score: test.score,
        linesAdded: test.linesAdded,
        linesRemoved: test.linesRemoved,
        casesDone: test.casesDone,
        delivered: test.deliveredAt !== null,
        result: test.result
          ? {
              parts: test.result.parts,
              targetsDone: test.result.targetsDone,
              targets: test.result.targets,
              controlsKept: test.result.controlsKept,
              controls: test.result.controls,
              error: test.result.error ?? null,
              cases: test.result.cases.map((item) => ({
                caseId: item.caseId,
                kind: item.kind,
                label: item.label,
                outcome: item.outcome,
                outcomeLabel: outcomeLabels[item.outcome as CaseOutcome] ?? item.outcome,
                reasons: item.reasons,
                reply: item.replies[0] ?? null,
              })),
            }
          : null,
      })),
    }
  }

  async submit(session: TrialSession, content: string): Promise<ExerciseTest> {
    const state = await this.state(session)
    if (!state) throw new RecruitingError('not_found', 'no exercise')
    const text = content.trim()
    if (!text || text.length > MAX_CONTENT) throw new RecruitingError('invalid_input', 'content size')
    const change = lineChange(editableOf(state.exercise), text)
    if (change.added + change.removed === 0) throw new RecruitingError('invalid_input', 'nothing changed')
    const test = await this.store.addTest({
      trialId: session.id,
      exerciseId: state.exercise.id,
      candidateId: session.candidateId,
      content: text,
      linesAdded: change.added,
      linesRemoved: change.removed,
      at: this.now(),
      canAdd: (tests) =>
        !tests.some((t) => t.deliveredAt || t.status === 'queued' || t.status === 'running') &&
        tests.filter((t) => t.status !== 'failed').length < EXERCISE_TEST_LIMIT,
    })
    if (!test) throw new RecruitingError('invalid_state', 'test not allowed')
    return test
  }

  async deliver(session: TrialSession, testNo: number): Promise<void> {
    if (!(await this.store.deliverTest(session.id, testNo, this.now()))) {
      throw new RecruitingError('invalid_state', 'test cannot be delivered')
    }
  }

  async runNext(): Promise<boolean> {
    const now = this.now()
    const test = await this.store.claimTest(now, new Date(now.getTime() - STALE_TEST_MS))
    if (!test) return false
    const [exercise, session] = await Promise.all([
      this.store.exercise(test.exerciseId),
      this.store.sessionById(test.trialId),
    ])
    const fail = (error: string) =>
      this.store.finishTest(test.id, {
        status: 'failed',
        score: null,
        at: this.now(),
        result: {
          parts: { goal: 0, controls: 0, size: 0 },
          targetsDone: 0,
          targets: 0,
          controlsKept: 0,
          controls: 0,
          cases: [],
          error,
        },
      })
    if (!exercise || !session) {
      await fail('missing')
      return true
    }
    const content = await this.store.readTestContent(
      agentReader('exercise_test'),
      session.candidateId,
      test.id,
    )
    if (!content) {
      await fail('missing')
      return true
    }
    const script = scriptWith(exercise, content)
    const cases = await Promise.all(
      exercise.cases.map(async (item) => {
        const result = await this.runCase(exercise, script, item)
        await this.store.countCase(test.id).catch(logFailure('exercise progress', test.id))
        return result
      }),
    )
    if (cases.some((item) => item.outcome === 'failed')) {
      await fail('incomplete')
      return true
    }
    const scored = scoreOutcomes(
      cases.map((item) => ({ kind: item.kind, outcome: item.outcome as CaseOutcome })),
      test.linesAdded + test.linesRemoved,
    )
    const result: TestResult = {
      parts: scored.parts,
      targetsDone: scored.targetsDone,
      targets: cases.filter((item) => item.kind === 'target').length,
      controlsKept: scored.controlsKept,
      controls: cases.filter((item) => item.kind === 'control').length,
      cases,
    }
    await this.store.finishTest(test.id, { status: 'done', result, score: scored.score, at: this.now() })
    return true
  }

  private async runCase(exercise: Exercise, script: string, item: ExerciseCase): Promise<CaseResult> {
    const replies: string[] = []
    const reasons: string[] = []
    const rounds: (boolean | null)[] = []
    for (let round = 0; round < EXERCISE_ROUNDS; round++) {
      try {
        const { reply } = await this.gateway.generate({
          feature: 'recruiting.exercise_reply',
          system: agentSystem(script),
          prompt: `## Conversation so far\n\n${conversationText(item.history)}\n\nWrite the next message of the agent.`,
          schema: replySchema,
          effort: 'low',
          maxTokens: 2000,
        })
        const verdict = await this.gateway.generate({
          feature: 'recruiting.exercise_judge',
          system: judgeSystem(item.kind, exercise.objective),
          prompt: judgePrompt(item, reply),
          schema: judgeSchema,
          effort: 'low',
          maxTokens: 2000,
        })
        replies.push(reply)
        reasons.push(verdict.reason)
        rounds.push(verdict.passed)
      } catch {
        rounds.push(null)
      }
    }
    return {
      caseId: item.id,
      kind: item.kind,
      label: item.label,
      outcome: caseOutcome(item.kind, rounds),
      replies,
      reasons,
    }
  }

  async review(session: TrialSession, reader: Parameters<TrialStore['readTestContent']>[0]) {
    const state = await this.state(session)
    if (!state) return null
    return {
      title: state.exercise.title,
      objective: state.exercise.objective,
      base: editableOf(state.exercise),
      tests: await Promise.all(
        state.tests.map(async (test) => ({
          ...test,
          content: await this.store.readTestContent(reader, session.candidateId, test.id),
        })),
      ),
    }
  }
}
