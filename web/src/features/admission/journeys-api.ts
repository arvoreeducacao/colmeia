import {
  type BoardRow,
  boardSchema,
  type JourneyContent,
  type JourneyConversation,
  type JourneyPhase,
  type OwnJourney,
  ownJourneySchema,
  type PersonJourney,
  personJourneySchema,
} from '../../../../src/journey/contract.js'
import { ApiError, fetchJsonOr } from '../../api/fetch-json.js'

export type { BoardRow, JourneyContent, JourneyConversation, JourneyPhase, OwnJourney, PersonJourney }

const journeysApi = '/api/journeys'
const examples = () => import('./journeys-example.js')
const dev = import.meta.env.DEV
const hidden = new Set([403, 404])

export const loadBoard = (signal: AbortSignal) =>
  fetchJsonOr(journeysApi, boardSchema, {
    signal,
    fallback: dev ? async () => (await examples()).boardExample() : undefined,
  })

export async function loadPersonJourney(
  requestId: string,
  signal: AbortSignal,
): Promise<PersonJourney | null> {
  try {
    return await fetchJsonOr(`${journeysApi}/${encodeURIComponent(requestId)}`, personJourneySchema, {
      signal,
      fallback: dev ? async () => (await examples()).personJourneyExample(requestId) : undefined,
    })
  } catch (error) {
    if (error instanceof ApiError && hidden.has(error.status)) return null
    throw error
  }
}

export const loadOwnJourney = (signal: AbortSignal) =>
  fetchJsonOr(`${journeysApi}/mine`, ownJourneySchema, {
    signal,
    fallback: dev ? async () => (await examples()).ownJourneyExample() : undefined,
  })
