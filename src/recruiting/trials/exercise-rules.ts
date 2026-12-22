import { z } from 'zod'

export const EXERCISE_ROUNDS = 2
export const EXERCISE_TEST_LIMIT = 5
const GOAL_POINTS = 7
const CONTROL_POINTS = 2
const SHORT_CHANGE_LINES = 5
const MEDIUM_CHANGE_LINES = 15

export const caseKinds = ['target', 'control'] as const
export type CaseKind = (typeof caseKinds)[number]

export const exerciseCaseSchema = z.object({
  id: z.string().trim().min(1).max(40),
  kind: z.enum(caseKinds),
  label: z.string().trim().min(1).max(80),
  summary: z.string().trim().min(1).max(400),
  wrong: z.string().trim().max(400).nullable().default(null),
  history: z
    .array(z.object({ speaker: z.enum(['lead', 'ai']), text: z.string().trim().min(1).max(4000) }))
    .min(1)
    .max(40),
  reference: z.string().trim().min(1).max(4000),
})
export type ExerciseCase = z.infer<typeof exerciseCaseSchema>

export const exerciseInputSchema = z
  .object({
    title: z.string().trim().min(1).max(160),
    objective: z.string().trim().min(1).max(2000),
    instructions: z.string().trim().min(1).max(4000),
    sectionTitle: z.string().trim().min(1).max(160).nullable().default(null),
    baseContent: z.string().trim().min(1).max(40_000),
    cases: z.array(exerciseCaseSchema).min(2).max(12),
  })
  .superRefine((input, ctx) => {
    if (!input.cases.some((c) => c.kind === 'target') || !input.cases.some((c) => c.kind === 'control')) {
      ctx.addIssue({ code: 'custom', message: 'needs target and control cases', path: ['cases'] })
    }
    if (new Set(input.cases.map((c) => c.id)).size !== input.cases.length) {
      ctx.addIssue({ code: 'custom', message: 'case ids repeat', path: ['cases'] })
    }
    if (input.sectionTitle && !sectionOf(input.baseContent, input.sectionTitle)) {
      ctx.addIssue({ code: 'custom', message: 'section not found', path: ['sectionTitle'] })
    }
    for (const item of input.cases) {
      if (item.history.at(-1)?.speaker !== 'lead') {
        ctx.addIssue({ code: 'custom', message: 'history must end with the school', path: ['cases'] })
      }
    }
  })
export type ExerciseInput = z.infer<typeof exerciseInputSchema>
export type Exercise = ExerciseInput & { id: string; status: 'active' | 'archived' }

const headingOf = (line: string) => line.match(/^(#{1,6})\s+(.+?)\s*$/)

export function sectionOf(
  script: string,
  title: string,
): { start: number; end: number; content: string } | null {
  const lines = script.split('\n')
  const start = lines.findIndex((line) => headingOf(line)?.[2]?.trim() === title.trim())
  if (start < 0) return null
  const level = headingOf(lines[start] as string)?.[1]?.length ?? 1
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    const heading = headingOf(lines[i] as string)
    if (heading && (heading[1]?.length ?? 7) <= level) {
      end = i
      break
    }
  }
  return {
    start,
    end,
    content: lines
      .slice(start + 1, end)
      .join('\n')
      .trim(),
  }
}

export function editableOf(exercise: Pick<Exercise, 'baseContent' | 'sectionTitle'>): string {
  if (!exercise.sectionTitle) return exercise.baseContent
  return sectionOf(exercise.baseContent, exercise.sectionTitle)?.content ?? ''
}

export function scriptWith(
  exercise: Pick<Exercise, 'baseContent' | 'sectionTitle'>,
  content: string,
): string {
  if (!exercise.sectionTitle) return content.trim()
  const section = sectionOf(exercise.baseContent, exercise.sectionTitle)
  if (!section) return exercise.baseContent
  const lines = exercise.baseContent.split('\n')
  return [...lines.slice(0, section.start + 1), content.trim(), '', ...lines.slice(section.end)]
    .join('\n')
    .trim()
}

const meaningfulLines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0)

export function lineChange(base: string, proposed: string): { added: number; removed: number } {
  const before = meaningfulLines(base)
  const after = meaningfulLines(proposed)
  const cols = after.length + 1
  const lcs = new Uint32Array((before.length + 1) * cols)
  for (let i = before.length - 1; i >= 0; i--) {
    for (let j = after.length - 1; j >= 0; j--) {
      lcs[i * cols + j] =
        before[i] === after[j]
          ? (lcs[(i + 1) * cols + j + 1] as number) + 1
          : Math.max(lcs[(i + 1) * cols + j] as number, lcs[i * cols + j + 1] as number)
    }
  }
  const common = lcs[0] ?? 0
  return { added: after.length - common, removed: before.length - common }
}

export type CaseOutcome = 'done' | 'not_done' | 'kept' | 'broken' | 'varied' | 'failed'

export function caseOutcome(kind: CaseKind, rounds: (boolean | null)[]): CaseOutcome {
  if (rounds.length === 0 || rounds.some((round) => round === null)) return 'failed'
  if (rounds.every(Boolean)) return kind === 'target' ? 'done' : 'kept'
  if (rounds.every((round) => round === false)) return kind === 'target' ? 'not_done' : 'broken'
  return 'varied'
}

const tenth = (value: number) => Math.round(value * 10 + Number.EPSILON) / 10

export function sizePoints(changedLines: number): number {
  if (changedLines <= SHORT_CHANGE_LINES) return 1
  return changedLines <= MEDIUM_CHANGE_LINES ? 0.5 : 0
}

export function scoreOutcomes(outcomes: { kind: CaseKind; outcome: CaseOutcome }[], changedLines: number) {
  const targets = outcomes.filter((entry) => entry.kind === 'target')
  const controls = outcomes.filter((entry) => entry.kind === 'control')
  const targetsDone = targets.filter((entry) => entry.outcome === 'done').length
  const controlsKept = controls.filter((entry) => entry.outcome === 'kept').length
  const goal = targets.length > 0 ? (GOAL_POINTS * targetsDone) / targets.length : 0
  const kept = controls.length > 0 ? (CONTROL_POINTS * controlsKept) / controls.length : 0
  const size = sizePoints(changedLines)
  return {
    score: tenth(goal + kept + size),
    parts: { goal: tenth(goal), controls: tenth(kept), size },
    targetsDone,
    controlsKept,
  }
}

export const replySchema = z.object({
  reply: z.string().describe('The next WhatsApp message of the agent, in Brazilian Portuguese'),
})

export const judgeSchema = z.object({
  passed: z.boolean(),
  reason: z.string().describe('One short sentence in Brazilian Portuguese, with no names'),
})

export const agentSystem = (script: string) =>
  [
    'You are the AI sales agent of a reading platform for schools in Brazil, talking to a school on WhatsApp.',
    'Follow the script below. Write only your next message: short, in Brazilian Portuguese, with no markdown.',
    '## Script',
    script,
  ].join('\n\n')

export const conversationText = (history: ExerciseCase['history']) =>
  history.map((turn) => `${turn.speaker === 'lead' ? 'School' : 'Agent'}: ${turn.text}`).join('\n')

export const judgeSystem = (kind: CaseKind, objective: string) =>
  [
    'You grade one reply of an AI sales agent in a training exercise. A job candidate changed part of the script the agent follows.',
    `The goal the change must reach: ${objective}`,
    kind === 'target'
      ? 'This moment calls for the goal. passed is true only when the new reply does what the goal asks. The reference reply shows the mistake the agent made before.'
      : 'This moment was already handled well, and the change must not break it. passed is true when the new reply is at least as good as the reference reply for moving the school toward a meeting with the person who decides, and does not go against the goal. Different wording with the same next step passes.',
    'Two runs of the same script never write the same words. Judge what the reply does, not its wording.',
  ].join('\n\n')

export const judgePrompt = (item: ExerciseCase, reply: string) =>
  [
    '## Conversation',
    conversationText(item.history),
    '## Reference reply',
    item.reference,
    ...(item.wrong ? ['## What was wrong before', item.wrong] : []),
    '## New reply',
    reply,
  ].join('\n\n')
