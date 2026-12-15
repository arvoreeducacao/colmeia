import { describe, expect, it } from 'vitest'
import { createCareersApi } from './api.js'
import { createInMemoryContent } from './content.js'
import { exampleContent, exampleOpenings } from './fixtures.js'
import { createInMemoryOpenings } from './openings.js'
import { careersPageSchema } from './types.js'

const api = () =>
  createCareersApi({
    openings: createInMemoryOpenings(exampleOpenings),
    content: createInMemoryContent(exampleContent),
  })

describe('careers api', () => {
  it('returns the page content and the published openings as cards, newest first', async () => {
    const response = await api().request('http://jobs.example.com/')
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('public, max-age=60')
    const page = careersPageSchema.parse(await response.json())
    expect(page.content.companyName).toBe('Colmeia Exemplo')
    expect(page.openings.map((o) => o.slug)).toEqual([
      'sdr-junior',
      'closer-junior',
      'product-designer',
      'analista-de-dados',
      'analista-de-eventos-pleno',
    ])
    expect(page.openings[0]).not.toHaveProperty('requirements')
  })

  it('returns one opening with its structured data pointing to the public page', async () => {
    const response = await api().request('http://jobs.example.com/openings/product-designer')
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.opening.requirements).toEqual(['Portfólio com produto digital lançado'])
    expect(body.companyName).toBe('Colmeia Exemplo')
    expect(body.structuredData.url).toBe('http://jobs.example.com/careers/product-designer')
  })

  it('uses the configured public page path in the structured data', async () => {
    const custom = createCareersApi({
      openings: createInMemoryOpenings(exampleOpenings),
      content: createInMemoryContent(exampleContent),
      publicPagePath: '/jobs',
    })
    const body = await (await custom.request('http://jobs.example.com/openings/sdr-junior')).json()
    expect(body.structuredData.url).toBe('http://jobs.example.com/jobs/sdr-junior')
  })

  it('answers not found for an opening that is not published', async () => {
    const response = await api().request('http://jobs.example.com/openings/closed-one')
    expect(response.status).toBe(404)
    expect(await response.json()).toEqual({ error: 'not_found' })
  })

  it('rejects content that breaks the schema', () => {
    expect(() => createInMemoryContent({ ...exampleContent, contactUrl: 'not a url' })).toThrow()
  })
})
