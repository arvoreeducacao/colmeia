import { z } from 'zod'
import type { Viewer } from '../../../../src/core/types.js'
import { type History, type HistoryPart, historySchema } from '../../../../src/profile/history.js'
import { ApiError, fetchJsonOr } from '../../api/fetch-json.js'
import type { Session } from '../../session/session.js'
import { type PersonMonth, personMonthSchema } from '../time/clock-api.js'
import { todayIn } from '../time/format.js'

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const personTimeOffSchema = z.object({
  personId: z.string(),
  requests: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(['vacation', 'day_off']),
      status: z.enum(['pending', 'approved']),
      startDate: calendarDate,
      endDate: calendarDate,
      days: z.number().int().positive(),
    }),
  ),
  periods: z.array(
    z.object({
      acquiredFrom: calendarDate,
      acquiredTo: calendarDate,
      deadline: calendarDate.nullable(),
      entitledDays: z.number(),
      takenDays: z.number(),
      remainingDays: z.number(),
      estimated: z.boolean().default(false),
    }),
  ),
})
export type PersonTimeOff = z.infer<typeof personTimeOffSchema>

export const personTimeOffPath = (personId: string) =>
  `/api/time/time-off/people/${encodeURIComponent(personId)}`
export const personMonthPath = (personId: string, month = todayIn().slice(0, 7)) =>
  `/api/time/clock/people/${encodeURIComponent(personId)}/months/${month}`
export const historyPath = (personId: string, part: HistoryPart) =>
  `/api/profile/people/${encodeURIComponent(personId)}/history/${part}`

const viewerOf = (session: Session): Viewer => ({ personId: session.person.id, roles: session.roles })

async function exampleLines() {
  const [{ exampleOrg }, { reportingLines }] = await Promise.all([
    import('../../../../src/org/fixtures.js'),
    import('../../../../src/profile/source.js'),
  ])
  return reportingLines(exampleOrg.people)
}

function exampleTimeOff(personId: string, session: Session) {
  return async (): Promise<PersonTimeOff> => {
    const [{ canSeePersonTimeOff }, { examplePersonTimeOff }, lines] = await Promise.all([
      import('../../../../src/time/time-off/access.js'),
      import('./example-data.js'),
      exampleLines(),
    ])
    if (!lines.has(personId)) throw new ApiError(404, personTimeOffPath(personId))
    if (!canSeePersonTimeOff(viewerOf(session), personId, lines)) {
      throw new ApiError(403, personTimeOffPath(personId))
    }
    return { ...examplePersonTimeOff, personId }
  }
}

function exampleMonth(personId: string, session: Session) {
  return async (): Promise<PersonMonth> => {
    const [{ canRead }, { timeClockTier }, { personMonthExample }, lines] = await Promise.all([
      import('../../../../src/core/policy.js'),
      import('../../../../src/time/routes.js'),
      import('../time/clock-examples.js'),
      exampleLines(),
    ])
    if (!lines.has(personId)) throw new ApiError(404, personMonthPath(personId))
    if (!canRead(viewerOf(session), personId, timeClockTier, lines)) {
      throw new ApiError(403, personMonthPath(personId))
    }
    return { ...personMonthExample, personId }
  }
}

function exampleHistory(personId: string, part: HistoryPart, session: Session) {
  return async (): Promise<History> => {
    const [{ loadHistory }, { inMemoryProfileSource }, { exampleProfileData }] = await Promise.all([
      import('../../../../src/profile/history.js'),
      import('../../../../src/profile/source.js'),
      import('../../../../src/profile/fixtures.js'),
    ])
    const result = await loadHistory({
      source: inMemoryProfileSource(exampleProfileData),
      viewer: viewerOf(session),
      personId,
      part,
    })
    if (result.status === 'ok') return result.history
    throw new ApiError(result.status === 'forbidden' ? 403 : 404, historyPath(personId, part))
  }
}

export const loadPersonTimeOff = (personId: string, session: Session) => (signal: AbortSignal) =>
  fetchJsonOr(personTimeOffPath(personId), personTimeOffSchema, {
    signal,
    fallback: import.meta.env.DEV ? exampleTimeOff(personId, session) : undefined,
  })

export const loadPersonMonth = (personId: string, session: Session) => (signal: AbortSignal) =>
  fetchJsonOr(personMonthPath(personId), personMonthSchema, {
    signal,
    fallback: import.meta.env.DEV ? exampleMonth(personId, session) : undefined,
  })

export const loadHistory = (personId: string, part: HistoryPart, session: Session) => (signal: AbortSignal) =>
  fetchJsonOr(historyPath(personId, part), historySchema, {
    signal,
    fallback: import.meta.env.DEV ? exampleHistory(personId, part, session) : undefined,
  })

export const isForbidden = (error: unknown) => error instanceof ApiError && error.status === 403
