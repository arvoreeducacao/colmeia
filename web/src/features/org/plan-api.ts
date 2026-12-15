import { type OfficePlan, officePlanSchema } from '../../../../src/org/plan.js'
import { fetchJsonOr } from '../../api/fetch-json.js'

export const officePlanPath = '/api/org/office/plan'

async function examplePlan(): Promise<OfficePlan> {
  return (await import('../../../../src/org/office-fixtures.js')).exampleOfficePlan
}

export function loadOfficePlan(signal: AbortSignal): Promise<OfficePlan> {
  return fetchJsonOr(officePlanPath, officePlanSchema, {
    signal,
    fallback: import.meta.env.DEV ? examplePlan : undefined,
  })
}

export type SaveOutcome =
  | { status: 'saved'; plan: OfficePlan }
  | { status: 'stale' }
  | { status: 'unknown_people'; personIds: string[] }
  | { status: 'invalid' }
  | { status: 'forbidden' }
  | { status: 'failed' }

export async function saveOfficePlan(plan: OfficePlan, fetcher: typeof fetch = fetch): Promise<SaveOutcome> {
  try {
    const response = await fetcher(officePlanPath, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify(plan),
    })
    if (response.ok) return { status: 'saved', plan: officePlanSchema.parse(await response.json()) }
    if (response.status === 409) return { status: 'stale' }
    if (response.status === 403) return { status: 'forbidden' }
    if (response.status === 400) return { status: 'invalid' }
    if (response.status === 422) {
      const body = (await response.json().catch(() => ({}))) as { personIds?: unknown }
      const personIds = Array.isArray(body.personIds)
        ? body.personIds.filter((item) => typeof item === 'string')
        : []
      return { status: 'unknown_people', personIds }
    }
    return { status: 'failed' }
  } catch {
    return { status: 'failed' }
  }
}
