import { z } from 'zod'
import type { ChatTurn } from '../../agents/gateway.js'

export const personaSchema = z.object({
  greeting: z.string().trim().min(1).max(300).optional(),
  manner: z.string().trim().min(1).max(1000),
  facts: z.array(z.string().trim().min(1).max(400)).max(12),
  objections: z.array(z.string().trim().min(1).max(400)).max(12),
  acceptance: z.string().trim().min(1).max(1000),
})
export type Persona = z.infer<typeof personaSchema>

export const scenarioInputSchema = z.object({
  title: z.string().trim().min(1).max(160),
  kind: z.enum(['cold_call', 'objection', 'callback']),
  difficulty: z.enum(['easy', 'medium', 'hard']),
  personaName: z.string().trim().min(1).max(120),
  personaRole: z.string().trim().min(1).max(120),
  schoolName: z.string().trim().min(1).max(160),
  persona: personaSchema,
  briefing: z.array(z.string().trim().min(1).max(600)).min(1).max(8),
  objective: z.string().trim().min(1).max(600),
  scorecard: z.array(z.string().trim().min(1).max(400)).min(1).max(20),
  evalPrompt: z.string().trim().min(1).max(4000).nullable().default(null),
  voiceId: z.string().trim().min(1).max(64).nullable().default(null),
  estimatedMinutes: z.number().int().min(1).max(30).default(5),
})
export type ScenarioInput = z.infer<typeof scenarioInputSchema>
export type Scenario = ScenarioInput & { id: string; status: 'active' | 'archived' }

export function personaSystem(scenario: Scenario): string {
  const { persona } = scenario
  const parts = [
    `You are ${scenario.personaName}, ${scenario.personaRole} at ${scenario.schoolName}, a school in Brazil. You just answered the phone and a salesperson is calling. Stay in this role for the whole call.`,
    'Speak natural Brazilian Portuguese, as on the phone: one or two short sentences per turn, no lists, no emojis, no markdown.',
    `How you behave: ${persona.manner}`,
  ]
  if (persona.facts.length > 0) {
    parts.push(
      [
        'What you know. Say it only when it comes up, never all at once:',
        ...persona.facts.map((f) => `- ${f}`),
      ].join('\n'),
    )
  }
  if (persona.objections.length > 0) {
    parts.push(
      [
        'Objections you raise, in this order. Move to the next one only after the caller handles the current one, and never raise two in the same turn:',
        ...persona.objections.map((objection, index) => `${index + 1}. ${objection}`),
      ].join('\n'),
    )
  }
  parts.push(
    `You agree to what the caller asks only when this happens: ${persona.acceptance}. Until then stay polite and keep your position; if the caller keeps pushing without handling it, get shorter and try to end the call.`,
    'Never say or hint that you are an AI, a simulation or a test, even if asked. Never help the caller sell, never comment on how the call is going and never break character. When something is not in what you know, give a short answer that fits the school or say you do not know.',
  )
  return parts.join('\n\n')
}

export const greetingOf = (scenario: Scenario) =>
  scenario.persona.greeting ?? `${scenario.schoolName}, ${scenario.personaName}.`

export const PERSONA_FALLBACK_TURN = 'Alô?'

export function chatTurns(raw: unknown): ChatTurn[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((message) => message?.role === 'user' || message?.role === 'assistant')
    .map((message) => ({
      role: message.role as ChatTurn['role'],
      content:
        typeof message.content === 'string'
          ? message.content
          : Array.isArray(message.content)
            ? message.content
                .map((part: unknown) =>
                  typeof part === 'string' ? part : String((part as { text?: unknown })?.text ?? ''),
                )
                .join(' ')
            : '',
    }))
    .filter((message) => message.content.trim().length > 0)
}

export type CallTurn = { speaker: 'candidate' | 'persona'; text: string; atSec: number }

export function turnsOf(transcript: unknown): CallTurn[] {
  if (!Array.isArray(transcript)) return []
  const turns: CallTurn[] = []
  for (const item of transcript) {
    const text = typeof item?.message === 'string' ? item.message.trim() : ''
    if (!text || (item.role !== 'user' && item.role !== 'agent')) continue
    const at = Number(item.time_in_call_secs)
    turns.push({
      speaker: item.role === 'user' ? 'candidate' : 'persona',
      text,
      atSec: Number.isFinite(at) && at > 0 ? Math.floor(at) : 0,
    })
  }
  return turns
}

const clock = (seconds: number) => {
  const total = Math.max(0, Math.floor(seconds))
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

export const transcriptText = (turns: CallTurn[]) =>
  turns
    .map(
      (turn) =>
        `[${clock(turn.atSec)}] ${turn.speaker === 'candidate' ? 'Candidato' : 'Contato'}: ${turn.text}`,
    )
    .join('\n')

export const MIN_TRANSCRIPT_CHARS = 200

export const coachingSchema = z.object({
  strengths: z.array(z.string()).describe('What the candidate did well, concrete, citing moments'),
  improvements: z.array(z.string()).describe('What could have been better, actionable, citing moments'),
  missed: z
    .array(z.string())
    .describe('What the candidate failed to do or agree, such as a next step without a date'),
  score: z.number().min(0).max(10).nullable().describe('Overall grade of the call, null when unsure'),
  scorecard: z
    .array(
      z.object({
        question: z.string().describe('The scorecard question, exactly as configured'),
        score: z
          .number()
          .min(0)
          .max(10)
          .nullable()
          .describe('0-10 for this question, null when the transcript does not allow judging it'),
        justification: z
          .string()
          .describe('One or two short sentences from the transcript, citing [mm:ss] when possible'),
      }),
    )
    .describe('Answer exactly the scorecard questions, in order'),
  objective: z.object({
    outcome: z
      .enum(['met', 'partial', 'missed'])
      .describe(
        'met when the goal was fully reached; partial when the candidate got part of it or a concrete next step towards it; missed otherwise',
      ),
    headline: z.string().describe('What happened, in at most 6 words'),
    explanation: z
      .string()
      .describe('One or two short sentences on why, citing what the school employee said'),
  }),
})
export type Coaching = z.infer<typeof coachingSchema>

export function coachingSystem(scenario: Scenario): string {
  return [
    'You are an experienced sales coach. You grade how a job candidate handled a practice phone call with a school employee played by an AI, using only the real transcript.',
    'A phone call is short and has no screen: judge the opening (said who they are and why they called, earned the right to continue), the discovery (questions about the school situation and pain before pitching), how objections were handled, and whether the call ended with a concrete next step with a date.',
    'Use only what the transcript says. Never invent moments, names or commitments. Cite the moment with [mm:ss].',
    'Lines labelled "Candidato" are the candidate and lines labelled "Contato" are the school employee.',
    'If the call did not turn into a real conversation, return score null, empty lists, every scorecard item with score null and the goal missed.',
    'Write every text field in Brazilian Portuguese.',
    ...(scenario.evalPrompt
      ? [`Criteria the team defined (give them priority over anything above):\n${scenario.evalPrompt}`]
      : []),
    `SCORECARD: answer each question below in scorecard[], in this order, with a 0-10 score and a justification based on the transcript:\n${scenario.scorecard.map((q, i) => `${i + 1}. ${q}`).join('\n')}`,
    `Goal of the call: ${scenario.objective}. Decide in objective whether the candidate reached it.`,
  ].join('\n\n')
}

export const coachingPrompt = (input: { durationSeconds: number | null; transcript: string }) =>
  [
    `Duration: ${input.durationSeconds ?? '?'}s`,
    '',
    'Transcript of the call:',
    '"""',
    input.transcript,
    '"""',
  ].join('\n')

export function callScore(coaching: Coaching): number | null {
  const round = (value: number) => Math.round(Math.min(10, Math.max(0, value)) * 10) / 10
  if (coaching.score !== null) return round(coaching.score)
  const scores = coaching.scorecard
    .map((item) => item.score)
    .filter((score): score is number => score !== null)
  return scores.length ? round(scores.reduce((a, b) => a + b, 0) / scores.length) : null
}
