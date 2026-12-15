import { describe, expect, it, vi } from 'vitest'
import { exampleContent, exampleOpenings } from '../../../../src/careers/fixtures.js'
import { ApiError } from '../../api/fetch-json.js'
import { careersSource, createExampleCareersClient, createHttpCareersClient } from './careers-client.js'

describe('careers client', () => {
  it('reads the page and an opening from the public careers api', async () => {
    const example = createExampleCareersClient()
    const page = await example.getPage()
    const opening = await example.getOpening('sdr-junior')
    const fetchFn = vi.fn(async (input: RequestInfo | URL) =>
      Response.json(String(input).endsWith('/openings/sdr-junior') ? opening : page),
    )
    const client = createHttpCareersClient(fetchFn)
    expect(await client.getPage()).toEqual(page)
    expect(await client.getOpening('sdr-junior')).toEqual(opening)
    expect(fetchFn.mock.calls.map(([path]) => path)).toEqual([
      '/public/careers',
      '/public/careers/openings/sdr-junior',
    ])
  })

  it('turns a missing opening into a not found error', async () => {
    const fetchFn = vi.fn(async () => Response.json({ error: 'not_found' }, { status: 404 }))
    await expect(createHttpCareersClient(fetchFn).getOpening('a/b')).rejects.toMatchObject({
      status: 404,
      path: '/public/careers/openings/a%2Fb',
    })
    await expect(createExampleCareersClient().getOpening('nope')).rejects.toBeInstanceOf(ApiError)
  })

  it('serves invented example data newest first, with job posting data', async () => {
    const client = createExampleCareersClient('https://careers.example.com')
    const page = await client.getPage()
    expect(page.content.companyName).toBe(exampleContent.companyName)
    expect(page.openings).toHaveLength(exampleOpenings.length)
    expect(page.openings[0]?.slug).toBe('sdr-junior')
    const opening = await client.getOpening('sdr-junior')
    expect(opening.structuredData).toMatchObject({
      '@type': 'JobPosting',
      url: 'https://careers.example.com/careers/sdr-junior',
    })
  })

  it('uses example data only in development unless told otherwise', () => {
    expect(careersSource(undefined, true).example).toBe(true)
    expect(careersSource(undefined, false).example).toBe(false)
    expect(careersSource('live', true).example).toBe(false)
    expect(careersSource('example', false).example).toBe(true)
  })
})
