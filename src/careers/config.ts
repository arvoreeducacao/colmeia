import { z } from 'zod'
import { type CareersContent, careersContentSchema } from './types.js'

export const careersContentVariable = 'CAREERS_CONTENT'

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    throw new Error(`${careersContentVariable} is not valid JSON`)
  }
}

export function loadCareersContent(env: NodeJS.ProcessEnv = process.env): CareersContent | null {
  const raw = env[careersContentVariable]?.trim()
  if (!raw) return null
  const value = parseJson(raw)
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${careersContentVariable} must be a JSON object`)
  }
  const orgName = env.ORG_NAME?.trim()
  const result = careersContentSchema.safeParse(orgName ? { companyName: orgName, ...value } : value)
  if (!result.success) {
    throw new Error(`${careersContentVariable} is invalid:\n${z.prettifyError(result.error)}`)
  }
  return result.data
}
