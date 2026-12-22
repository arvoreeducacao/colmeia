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

  it('reads the assessment and posts an application to the public recruiting api', async () => {
    const assessment = {
      title: 'SDR Júnior',
      case: 'Um caso',
      maxChars: 600,
      timeLimitMinutes: 20,
      questions: [{ id: 'start', text: 'Quando começa?', options: [], required: false }],
    }
    const fetchFn = vi.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith('/assessment')
        ? Response.json(assessment)
        : Response.json({ received: true }, { status: 202 }),
    )
    const client = createHttpCareersClient(fetchFn)
    expect(await client.getAssessment('a/b')).toEqual(assessment)
    const input = {
      name: 'Pessoa Exemplo',
      email: 'pessoa@example.com',
      phone: null,
      city: 'Rio de Janeiro',
      resumeText: 'Dois anos em vendas',
      resumePdf: null,
      resumeDocx: null,
      heardFrom: 'linkedin' as const,
      referredBy: null,
      linkedinUrl: 'linkedin.com/in/pessoa',
      answers: [{ questionId: 'start', answer: 'Em janeiro' }],
      assessmentAnswer: 'Minha resposta',
    }
    await client.apply('a/b', input)
    const calls = fetchFn.mock.calls as unknown as [string, RequestInit | undefined][]
    expect(calls.map(([path]) => path)).toEqual([
      '/public/recruiting/openings/a%2Fb/assessment',
      '/public/recruiting/openings/a%2Fb/applications',
    ])
    expect(calls[1]?.[1]?.method).toBe('POST')
    expect(JSON.parse(String(calls[1]?.[1]?.body))).toEqual({ ...input, source: 'careers_page' })
    await client.apply('a/b', input, 'linkedin')
    expect(JSON.parse(String(calls[2]?.[1]?.body))).toMatchObject({ source: 'linkedin' })
  })

  it('turns a refused application into a typed error', async () => {
    const fetchFn = vi.fn(async () => Response.json({ error: 'invalid_input' }, { status: 400 }))
    await expect(
      createHttpCareersClient(fetchFn).apply('sdr-junior', {
        name: 'x',
        email: 'x',
        phone: null,
        city: null,
        resumeText: 'x',
        resumePdf: null,
        resumeDocx: null,
        heardFrom: null,
        referredBy: null,
        linkedinUrl: null,
        answers: [],
        assessmentAnswer: 'x',
      }),
    ).rejects.toMatchObject({ status: 400 })
  })

  it('gives every example opening a case and records example applications', async () => {
    const client = createExampleCareersClient()
    expect((await client.getAssessment('sdr-junior')).case).toContain('WhatsApp')
    expect((await client.getAssessment('product-designer')).case).toContain('orgulha')
    await expect(client.getAssessment('nope')).rejects.toMatchObject({ status: 404 })
    const input = {
      name: 'Pessoa Exemplo',
      email: 'pessoa@example.com',
      phone: null,
      city: null,
      resumeText: 'Experiência',
      assessmentAnswer: 'Resposta',
    }
    await client.apply('sdr-junior', input)
    expect(client.applications).toEqual([{ slug: 'sdr-junior', input }])
    await expect(client.apply('nope', input)).rejects.toMatchObject({ status: 404 })
  })
})

describe('published pages', () => {
  it('reads a published page and falls back to null when there is none', async () => {
    const page = { html: '<p>oi</p>', css: '', version: 2 }
    const fetcher = (async (input: RequestInfo | URL) =>
      String(input) === '/public/careers/pages/careers'
        ? new Response(JSON.stringify(page))
        : new Response('{}', { status: 404 })) as typeof fetch
    const client = createHttpCareersClient(fetcher)
    expect(await client.getPublishedPage('careers')).toEqual(page)
    expect(await client.getPublishedPage('opening')).toBeNull()
  })

  it('keeps published pages in the example client', async () => {
    const client = createExampleCareersClient()
    expect(await client.getPublishedPage('careers')).toBeNull()
    client.published.set('careers', { html: '<p>oi</p>', css: '', version: 1 })
    expect(await client.getPublishedPage('careers')).toEqual({ html: '<p>oi</p>', css: '', version: 1 })
  })
})

describe('public brand', () => {
  it('reads the saved brand and falls back to null when it fails', async () => {
    const brand = {
      name: 'Example Co',
      logo: { light: '/public/theme/images/logo_light?v=1', dark: null },
      mark: null,
    }
    const ok = (async () => new Response(JSON.stringify(brand))) as typeof fetch
    const down = (async () => new Response('{}', { status: 500 })) as typeof fetch
    expect(await createHttpCareersClient(ok).getBrand()).toEqual(brand)
    expect(await createHttpCareersClient(down).getBrand()).toBeNull()
    expect(await createExampleCareersClient().getBrand()).toBeNull()
  })
})
