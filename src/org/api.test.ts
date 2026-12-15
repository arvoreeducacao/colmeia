import { describe, expect, it } from 'vitest'
import { createOrgApi } from './api.js'
import { orgChartSchema } from './chart.js'
import { exampleOrg } from './fixtures.js'
import { inMemoryOrgSource } from './source.js'

describe('org api', () => {
  it('answers the org chart built from the source', async () => {
    const api = createOrgApi({ source: inMemoryOrgSource(exampleOrg), today: () => '2026-12-15' })
    const response = await api.request('/chart')
    expect(response.status).toBe(200)
    const chart = orgChartSchema.parse(await response.json())
    expect(chart.top?.name).toBe('Teresa Vasconcelos')
    expect(chart.arriving).toBe(2)
  })
})
