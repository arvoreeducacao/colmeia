import { describe, expect, it } from 'vitest'
import { exampleOpenings } from './fixtures.js'
import { createInMemoryOpenings, jobPostingJsonLd, sortForPage, toCard } from './openings.js'
import type { PublishedOpening } from './types.js'

const base = exampleOpenings[0] as PublishedOpening

describe('published openings', () => {
  it('lists and finds openings by slug', async () => {
    const source = createInMemoryOpenings(exampleOpenings)
    expect(await source.listPublished()).toHaveLength(exampleOpenings.length)
    expect((await source.getPublished('product-designer'))?.title).toBe('Product Designer')
    expect(await source.getPublished('missing')).toBeUndefined()
  })

  it('rejects duplicate slugs and invalid openings', () => {
    expect(() => createInMemoryOpenings([base, base])).toThrow('duplicate opening slug')
    expect(() => createInMemoryOpenings([{ ...base, slug: 'Not A Slug' }])).toThrow()
    expect(() =>
      createInMemoryOpenings([
        { ...base, pay: { currency: 'BRL', min: 5000, max: 4000, commission: false } },
      ]),
    ).toThrow()
  })

  it('shows the newest first and breaks ties by title', () => {
    const sameDay = { ...base, slug: 'a-first', title: 'Atendimento', publishedAt: base.publishedAt }
    const older = { ...base, slug: 'older', title: 'Older', publishedAt: '2026-01-01T00:00:00Z' }
    expect(sortForPage([older, base, sameDay]).map((o) => o.slug)).toEqual(['a-first', 'sdr-junior', 'older'])
  })

  it('keeps only public card fields in the list', () => {
    expect(Object.keys(toCard(base)).sort()).toEqual([
      'pay',
      'slug',
      'team',
      'teamSize',
      'title',
      'workplace',
    ])
  })
})

describe('job posting structured data', () => {
  it('describes a hybrid opening with a single salary and a city', () => {
    const data = jobPostingJsonLd(base, 'Colmeia Exemplo', 'https://jobs.example.com/careers/sdr-junior')
    expect(data).toMatchObject({
      '@type': 'JobPosting',
      title: 'SDR Júnior',
      datePosted: '2026-12-09',
      employmentType: 'FULL_TIME',
      hiringOrganization: { name: 'Colmeia Exemplo' },
      jobLocation: { address: { addressLocality: 'Rio de Janeiro', addressCountry: 'BR' } },
      baseSalary: { currency: 'BRL', value: { value: 2000, unitText: 'MONTH' } },
    })
    expect(data).not.toHaveProperty('jobLocationType')
  })

  it('describes a remote opening with a salary range and no city', () => {
    const remote = exampleOpenings.find((o) => o.slug === 'product-designer') as PublishedOpening
    const data = jobPostingJsonLd(
      remote,
      'Colmeia Exemplo',
      'https://jobs.example.com/careers/product-designer',
    )
    expect(data).toMatchObject({
      jobLocationType: 'TELECOMMUTE',
      applicantLocationRequirements: { name: 'BR' },
      baseSalary: { value: { minValue: 9000, maxValue: 12000 } },
    })
    expect(data).not.toHaveProperty('jobLocation')
  })

  it('leaves out salary and contract when the opening does not publish them', () => {
    const data = jobPostingJsonLd(
      { ...base, pay: null, contract: null },
      'Colmeia Exemplo',
      'https://x.example',
    )
    expect(data).not.toHaveProperty('baseSalary')
    expect(data).not.toHaveProperty('employmentType')
  })
})
