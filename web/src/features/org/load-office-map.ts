import { buildOfficeMap, type OfficeMap, officeMapSchema } from '../../../../src/org/office.js'
import { fetchJsonOr } from '../../api/fetch-json.js'

export const officeMapPath = '/api/org/office'

async function exampleOfficeMap(): Promise<OfficeMap> {
  const [{ exampleOrg }, { exampleAssignments, exampleFloors }] = await Promise.all([
    import('../../../../src/org/fixtures.js'),
    import('../../../../src/org/office-fixtures.js'),
  ])
  return buildOfficeMap({
    floors: exampleFloors,
    assignments: exampleAssignments,
    people: exampleOrg.people,
    teams: exampleOrg.teams,
    today: new Date().toISOString().slice(0, 10),
  })
}

export function loadOfficeMap(signal: AbortSignal): Promise<OfficeMap> {
  return fetchJsonOr(officeMapPath, officeMapSchema, {
    signal,
    fallback: import.meta.env.DEV ? exampleOfficeMap : undefined,
  })
}
