import { describe, expect, it } from 'vitest'
import { createOrgApi } from './api.js'
import { orgChartSchema } from './chart.js'
import { exampleOrg } from './fixtures.js'
import { inMemoryOfficeSource, officeMapSchema } from './office.js'
import { exampleAssignments, exampleFloors } from './office-fixtures.js'
import { inMemoryOrgSource } from './source.js'

const api = createOrgApi({
  source: inMemoryOrgSource(exampleOrg),
  office: inMemoryOfficeSource({ floors: exampleFloors, assignments: exampleAssignments }),
  today: () => '2026-12-15',
})

describe('org api', () => {
  it('answers the org chart built from the source', async () => {
    const response = await api.request('/chart')
    expect(response.status).toBe(200)
    const chart = orgChartSchema.parse(await response.json())
    expect(chart.top?.name).toBe('Teresa Vasconcelos')
    expect(chart.arriving).toBe(2)
  })

  it('answers the office map with who sits at each desk', async () => {
    const response = await api.request('/office')
    expect(response.status).toBe(200)
    const map = officeMapSchema.parse(await response.json())
    expect(map.floors.map((floor) => floor.name)).toEqual(['3º andar', '4º andar'])
    expect(map.seated).toBe(28)
  })
})
