import { z } from 'zod'
import { fetchJsonOr } from '../../api/fetch-json.js'
import { learningApi, post } from './api.js'

export const verdictSchema = z.enum(['safe', 'suspicious', 'likely_scam'])
export type AssistantVerdict = z.infer<typeof verdictSchema>

const answerSchema = z.object({
  reply: z.string(),
  verdict: verdictSchema.nullable(),
  signals: z.array(z.string()),
  reported: z.boolean(),
})
export type AssistantAnswer = z.infer<typeof answerSchema>

const questionsSchema = z.array(
  z.object({ id: z.string(), text: z.string(), verdict: verdictSchema, askedAt: z.string() }),
)
export type SecurityQuestions = z.infer<typeof questionsSchema>

export const askAssistant = (text: string) =>
  post('/me/security-questions', answerSchema, { text }, undefined)

export const loadSecurityQuestions = (signal: AbortSignal) =>
  fetchJsonOr(`${learningApi}/security-questions`, questionsSchema, { signal })
