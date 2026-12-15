import { myDeskAnswerSchema, myDeskRefusalSchema } from '../../../../src/org/my-desk.js'
import type { MyDeskOutcome } from './my-desk.js'

export const myDeskPath = '/api/org/office/my-desk'

async function defaultFetcher(input: string, init?: RequestInit): Promise<Response> {
  if (!import.meta.env.DEV) return fetch(input, init)
  return (await import('./dev-office.js')).devAwareFetch(input, init)
}

export async function saveMyDesk(
  deskId: string | null,
  fetcher: (input: string, init?: RequestInit) => Promise<Response> = defaultFetcher,
): Promise<MyDeskOutcome> {
  try {
    const response = await fetcher(myDeskPath, {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ deskId }),
    })
    const body: unknown = await response.json().catch(() => null)
    if (response.ok) {
      const answer = myDeskAnswerSchema.safeParse(body)
      return answer.success ? { status: 'saved', office: answer.data.office } : { status: 'failed' }
    }
    if (response.status === 409 || response.status === 404) {
      const refusal = myDeskRefusalSchema.safeParse(body)
      if (refusal.success) return { status: refusal.data.error, office: refusal.data.office }
      if (response.status === 404) return { status: 'unknown_desk', office: null }
      return { status: 'desk_taken', office: null }
    }
    if (response.status === 403) return { status: 'not_present' }
    return { status: 'failed' }
  } catch {
    return { status: 'failed' }
  }
}
