import { buildOrgChart, type OrgChart, orgChartSchema } from '../../../../src/org/chart.js'
import { fetchJsonOr } from '../../api/fetch-json.js'

export const orgChartPath = '/api/org/chart'

async function exampleChart(): Promise<OrgChart> {
  const { exampleOrg } = await import('../../../../src/org/fixtures.js')
  return buildOrgChart({ ...exampleOrg, today: new Date().toISOString().slice(0, 10) })
}

export function loadOrgChart(signal: AbortSignal): Promise<OrgChart> {
  return fetchJsonOr(orgChartPath, orgChartSchema, {
    signal,
    fallback: import.meta.env.DEV ? exampleChart : undefined,
  })
}
