import { z } from 'zod'
import type { AgentActionLog } from '../agents/actions.js'
import { runAgentStep } from '../agents/actions.js'
import type { ModelGateway } from '../agents/gateway.js'
import type { FlowDefinition, FlowKind, FlowPlan } from './model.js'

export const PLANNER = 'flows'

export type PlanCandidate = { id: string; name: string; definition: FlowDefinition }

export type PlanInput = {
  kind: FlowKind
  title: string
  text: string
  subject: string
  candidates: readonly PlanCandidate[]
  lessons: readonly string[]
}

export type PlanChoice = FlowPlan & { templateId: string }

const planSchema = z.object({
  templateId: z.string(),
  templateReason: z.string().max(300),
  summary: z.string().min(1).max(600),
  skip: z.array(z.object({ key: z.string(), reason: z.string().min(1).max(200) })).max(40),
  missing: z.array(z.string().min(1).max(200)).max(10),
})

export const planSystem = `You plan requests to the people team of a company. The people team configured templates for each kind of request; each template lists its steps, who does each one and where a person approves.

Pick the template that fits the request. Skip a step only when it clearly does not apply to this case. A step a person owns or with an approval point is never skipped. List what is missing for the steps to run, as short questions to the people team.

Lessons are corrections the people team made on earlier requests; follow them.

Write templateReason, summary, skip reasons and missing items in Brazilian Portuguese, short and plain, for the people team. Never write personal data you were not given.`

const describeStep = (step: FlowDefinition['steps'][number]) =>
  [
    `- ${step.key}: ${step.name}`,
    step.detail ? ` (${step.detail})` : '',
    `; owner ${step.owner}`,
    step.approval ? `; approved by ${step.approval}` : '',
    `; day ${step.day}${step.until ? ' at the latest' : ''}`,
    step.prepares ? `; the agent prepares: ${step.prepares}` : '',
  ].join('')

export function planPrompt(input: PlanInput): string {
  const templates = input.candidates
    .map((candidate) =>
      [
        `Template ${candidate.id} "${candidate.name}" (starts with ${candidate.definition.startsWith}, steps count from ${candidate.definition.anchor}):`,
        ...candidate.definition.steps.map(describeStep),
        ...candidate.definition.documents.map(
          (document) => `Reference "${document.title}": ${document.body.slice(0, 2000)}`,
        ),
      ].join('\n'),
    )
    .join('\n\n')
  return [
    `Kind of request: ${input.kind}`,
    `Title: ${input.title}`,
    `Request: ${input.text}`,
    `Subject: ${input.subject || 'none'}`,
    '',
    templates,
    '',
    input.lessons.length
      ? `Lessons:\n${input.lessons.map((lesson) => `- ${lesson}`).join('\n')}`
      : 'Lessons: none',
  ].join('\n')
}

const locked = (step: FlowDefinition['steps'][number]) => step.owner !== 'agent' || step.approval !== null

export function wholePlan(candidate: PlanCandidate, summary: string): PlanChoice {
  return { templateId: candidate.id, templateReason: null, summary, missing: [], skipped: [] }
}

export async function writePlan(
  gateway: ModelGateway,
  log: AgentActionLog,
  input: PlanInput & { subjectRef: string },
): Promise<PlanChoice> {
  const answer = await runAgentStep(gateway, log, {
    agent: PLANNER,
    action: 'plan',
    subjectRef: input.subjectRef,
    recordedInput: { kind: input.kind, templates: input.candidates.map((candidate) => candidate.id) },
    call: {
      feature: 'flow_plan',
      system: planSystem,
      prompt: planPrompt(input),
      schema: planSchema,
      effort: 'medium',
      maxTokens: 4000,
    },
  })
  const chosen =
    input.candidates.find((candidate) => candidate.id === answer.templateId) ?? input.candidates[0]
  if (!chosen) throw new Error('there is no template to plan with')
  const steps = new Map(chosen.definition.steps.map((step) => [step.key, step]))
  const skipped = answer.skip.filter((skip) => {
    const step = steps.get(skip.key)
    return step !== undefined && !locked(step)
  })
  return {
    templateId: chosen.id,
    templateReason: chosen.id === answer.templateId ? answer.templateReason : null,
    summary: answer.summary,
    missing: answer.missing,
    skipped,
  }
}

const suggestionSchema = z.object({
  suggestions: z
    .array(
      z.object({
        text: z.string().min(1).max(240),
        definition: z.unknown(),
      }),
    )
    .max(5),
})

export const suggestSystem = `You keep the flow templates of a people team up to date. You get one template and the corrections people made on requests that ran on it since it was last published.

Propose a change to the template only when several corrections point to the same gap. Each proposal is one change, explained in one short sentence in Brazilian Portuguese, with the whole template definition after the change. Keep every key, owner and approval point you do not need to change. Do not repeat a proposal the people team dismissed. When nothing points to a change, return no proposals.`

export async function suggestChanges(
  gateway: ModelGateway,
  log: AgentActionLog,
  input: {
    templateId: string
    name: string
    definition: FlowDefinition
    corrections: readonly string[]
    dismissed: readonly string[]
  },
): Promise<{ text: string; definition: unknown }[]> {
  const answer = await runAgentStep(gateway, log, {
    agent: PLANNER,
    action: 'suggest_template_changes',
    subjectRef: `flow_template:${input.templateId}`,
    recordedInput: { corrections: input.corrections.length, dismissed: input.dismissed.length },
    call: {
      feature: 'flow_template_suggestions',
      system: suggestSystem,
      prompt: [
        `Template "${input.name}":`,
        JSON.stringify(input.definition),
        '',
        `Corrections:\n${input.corrections.map((item) => `- ${item}`).join('\n')}`,
        '',
        input.dismissed.length
          ? `Dismissed proposals:\n${input.dismissed.map((item) => `- ${item}`).join('\n')}`
          : 'Dismissed proposals: none',
      ].join('\n'),
      schema: suggestionSchema,
      effort: 'medium',
      maxTokens: 12000,
    },
  })
  return answer.suggestions
}
