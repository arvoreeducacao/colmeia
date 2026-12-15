import { describe, expect, it } from 'vitest'
import { loadCareersContent } from './config.js'
import { exampleContent, exampleOpenings } from './fixtures.js'
import { createPublicCareers } from './index.js'
import { createInMemoryOpenings } from './openings.js'

const json = (value: unknown) => JSON.stringify(value)

describe('careers content configuration', () => {
  it('leaves the careers page off without content', () => {
    expect(loadCareersContent({})).toBeNull()
    expect(loadCareersContent({ CAREERS_CONTENT: '  ' })).toBeNull()
  })

  it('reads the page content from JSON', () => {
    expect(loadCareersContent({ CAREERS_CONTENT: json(exampleContent) })).toEqual(exampleContent)
  })

  it('takes the company name from the organization name when the content has none', () => {
    const { companyName: _omitted, ...withoutName } = exampleContent
    const content = loadCareersContent({ CAREERS_CONTENT: json(withoutName), ORG_NAME: ' Outra Exemplo ' })
    expect(content?.companyName).toBe('Outra Exemplo')
  })

  it('keeps the company name of the content over the organization name', () => {
    const content = loadCareersContent({ CAREERS_CONTENT: json(exampleContent), ORG_NAME: 'Outra Exemplo' })
    expect(content?.companyName).toBe(exampleContent.companyName)
  })

  it('refuses broken JSON, a non-object and content that breaks the schema', () => {
    expect(() => loadCareersContent({ CAREERS_CONTENT: '{' })).toThrow('CAREERS_CONTENT is not valid JSON')
    expect(() => loadCareersContent({ CAREERS_CONTENT: '[]' })).toThrow('must be a JSON object')
    expect(() =>
      loadCareersContent({ CAREERS_CONTENT: json({ ...exampleContent, contactUrl: 'nope' }) }),
    ).toThrow(/CAREERS_CONTENT is invalid[\s\S]*contactUrl/)
  })
})

describe('public careers routes', () => {
  const openings = createInMemoryOpenings(exampleOpenings)

  it('is not created without content', () => {
    expect(createPublicCareers({ openings, env: {} })).toBeNull()
  })

  it('serves the page with the configured content and the published openings', async () => {
    const app = createPublicCareers({ openings, env: { CAREERS_CONTENT: json(exampleContent) } })
    const response = await app?.request('/')
    expect(response?.status).toBe(200)
    const body = await response?.json()
    expect(body.content.companyName).toBe(exampleContent.companyName)
    expect(body.openings).toHaveLength(exampleOpenings.length)
  })
})
