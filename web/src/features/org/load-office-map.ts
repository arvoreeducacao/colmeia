import { type OfficeMap, officeMapSchema } from '../../../../src/org/office.js'
import { fetchJsonOr } from '../../api/fetch-json.js'

export const officeMapPath = '/api/org/office'

async function exampleOfficeMap(): Promise<OfficeMap> {
  const { devOfficeRequest } = await import('./dev-office.js')
  return officeMapSchema.parse(await (await devOfficeRequest('/office')).json())
}

export function loadOfficeMap(signal: AbortSignal): Promise<OfficeMap> {
  return fetchJsonOr(officeMapPath, officeMapSchema, {
    signal,
    fallback: import.meta.env.DEV ? exampleOfficeMap : undefined,
  })
}
