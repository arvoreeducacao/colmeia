import {
  type OwnRequest,
  type PeopleBoard,
  type PeopleRequests,
  peopleRequestsSchema,
} from '../../../../src/people-requests/model.js'
import { fetchJsonOr } from '../../api/fetch-json.js'

export type { OwnRequest, PeopleBoard, PeopleRequests }

export const peopleRequestsPath = '/api/people-requests'

export const loadPeopleRequests = (signal: AbortSignal) =>
  fetchJsonOr(peopleRequestsPath, peopleRequestsSchema, {
    signal,
    fallback: import.meta.env.DEV
      ? async () => (await import('./example.js')).examplePeopleRequests()
      : undefined,
  })
