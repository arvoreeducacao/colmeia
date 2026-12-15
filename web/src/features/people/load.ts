import {
  type PeopleList,
  type Profile,
  peopleListSchema,
  profileSchema,
} from '../../../../src/profile/profile.js'
import { ApiError, fetchJsonOr } from '../../api/fetch-json.js'
import type { Session } from '../../session/session.js'
import { localToday } from './format.js'

export const peoplePath = '/api/profile/people'
export const personPath = (personId: string) => `/api/profile/people/${encodeURIComponent(personId)}`

async function examplePeople(): Promise<PeopleList> {
  const [{ buildPeopleList }, { exampleOrg }] = await Promise.all([
    import('../../../../src/profile/profile.js'),
    import('../../../../src/org/fixtures.js'),
  ])
  return buildPeopleList({ ...exampleOrg, today: localToday() })
}

function exampleProfile(personId: string, session: Session) {
  return async (): Promise<Profile> => {
    const [{ loadProfile }, { inMemoryProfileSource }, { exampleProfileData }] = await Promise.all([
      import('../../../../src/profile/profile.js'),
      import('../../../../src/profile/source.js'),
      import('../../../../src/profile/fixtures.js'),
    ])
    const profile = await loadProfile({
      source: inMemoryProfileSource(exampleProfileData),
      viewer: { personId: session.person.id, roles: session.roles },
      personId,
      today: localToday(),
    })
    if (!profile) throw new ApiError(404, personPath(personId))
    return profile
  }
}

export function loadPeople(signal: AbortSignal): Promise<PeopleList> {
  return fetchJsonOr(peoplePath, peopleListSchema, {
    signal,
    fallback: import.meta.env.DEV ? examplePeople : undefined,
  })
}

export function loadPerson(personId: string, session: Session, signal: AbortSignal): Promise<Profile> {
  return fetchJsonOr(personPath(personId), profileSchema, {
    signal,
    fallback: import.meta.env.DEV ? exampleProfile(personId, session) : undefined,
  })
}
