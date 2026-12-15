import { z } from 'zod'
import { ApiError } from '../../api/fetch-json.js'
import { learningApi } from './api.js'

export const agentVerdicts = ['safe', 'suspicious', 'likely_scam'] as const
export const agentSignals = ['lookalike', 'credential', 'payment', 'attachment', 'urgency', 'link'] as const

export const agentAnswerSchema = z.object({
  verdict: z.enum(agentVerdicts),
  signals: z.array(z.enum(agentSignals)),
  compromised: z.boolean(),
  reply: z.string().nullable(),
  reportEmail: z.string().nullable(),
  technical: z.object({ domains: z.array(z.string()), urls: z.number() }).nullable(),
})

export type AgentAnswer = z.infer<typeof agentAnswerSchema>
export type AgentVerdict = AgentAnswer['verdict']
export type AgentSignal = AgentAnswer['signals'][number]

export const agentAnswerPath = `${learningApi}/agent/answer`

async function exampleAnswer(text: string): Promise<AgentAnswer> {
  const { analyzeText, classify } = await import('../../../../src/learning/agent/rules.js')
  const analysis = analyzeText(text, 'example.com')
  return {
    verdict: classify(analysis),
    signals: analysis.signals,
    compromised: analysis.compromised,
    reply: null,
    reportEmail: 'seguranca@example.com',
    technical: null,
  }
}

export async function askAgent(text: string): Promise<AgentAnswer> {
  try {
    const response = await fetch(agentAnswerPath, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
    })
    if (!response.ok) throw new ApiError(response.status, agentAnswerPath)
    return agentAnswerSchema.parse(await response.json())
  } catch (error) {
    const unreachable = !(error instanceof ApiError) || error.status === 404 || error.status >= 500
    if (import.meta.env.DEV && unreachable) return exampleAnswer(text)
    throw error
  }
}
