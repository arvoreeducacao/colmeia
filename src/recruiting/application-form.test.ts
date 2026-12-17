import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { people } from '../core/fixtures.js'
import { testDatabaseUrl } from '../db/test-database.js'
import { candidate, createHarness, type Harness } from './test-harness.js'
import { linkedinUrlSchema } from './types.js'

const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n').toString('base64')

describe('LinkedIn address of a candidate', () => {
  it('takes only a linkedin.com address and keeps it without query or trailing slash', () => {
    expect(linkedinUrlSchema.parse('linkedin.com/in/pessoa/')).toBe('https://linkedin.com/in/pessoa')
    expect(linkedinUrlSchema.parse('https://www.LinkedIn.com/in/pessoa?utm=x')).toBe(
      'https://www.linkedin.com/in/pessoa',
    )
    expect(linkedinUrlSchema.safeParse('https://linkedin.com.example.com/in/x').success).toBe(false)
    expect(linkedinUrlSchema.safeParse('javascript:alert(1)').success).toBe(false)
  })
})

describe.skipIf(!testDatabaseUrl)('the application form beyond the pasted resume', () => {
  let h: Harness
  let opening: { id: string; slug: string }

  beforeAll(async () => {
    h = await createHarness()
    opening = await h.openOpening()
  }, 30_000)

  afterAll(async () => {
    await h.close()
  })

  it('lets the people team set the questions of the opening and shows them on the public form', async () => {
    const questions = [
      { id: 'school-sales', text: 'Você já vendeu para escolas?', options: ['Sim', 'Não'], required: true },
      { id: 'start', text: 'Quando você poderia começar?' },
    ]
    const denied = await h.call(people.manager, 'PUT', `/openings/${opening.id}/setup/questions`, {
      questions,
    })
    expect(denied.status).toBe(403)
    const saved = await h.call(people.peopleTeam, 'PUT', `/openings/${opening.id}/setup/questions`, {
      questions,
    })
    expect(saved.status).toBe(200)
    expect(saved.body.questions).toEqual([
      { id: 'school-sales', text: 'Você já vendeu para escolas?', options: ['Sim', 'Não'], required: true },
      { id: 'start', text: 'Quando você poderia começar?', options: [], required: false },
    ])
    const form = await (await h.app.request(`/public/recruiting/openings/${opening.slug}/assessment`)).json()
    expect(form.questions.map((q: { id: string }) => q.id)).toEqual(['school-sales', 'start'])
  })

  it('refuses a missing required answer, an unknown option, no resume at all and a file that is not a PDF', async () => {
    const base = { answers: [{ questionId: 'school-sales', answer: 'Sim' }] }
    expect((await h.apply(opening.slug, candidate('A', 'a@example.com'))).status).toBe(400)
    expect(
      (
        await h.apply(
          opening.slug,
          candidate('B', 'b@example.com', { answers: [{ questionId: 'school-sales', answer: 'Talvez' }] }),
        )
      ).status,
    ).toBe(400)
    expect(
      (await h.apply(opening.slug, candidate('C', 'c@example.com', { ...base, resumeText: '' }))).status,
    ).toBe(400)
    const notPdf = Buffer.from('hello world').toString('base64')
    expect(
      (
        await h.apply(
          opening.slug,
          candidate('D', 'd@example.com', { ...base, resumeText: '', resumePdf: notPdf }),
        )
      ).status,
    ).toBe(400)
  })

  it('takes the PDF, LinkedIn and answers, gives the PDF to the screening and shows them to the team', async () => {
    const response = await h.apply(
      opening.slug,
      candidate('Nina Prado', 'nina@example.com', {
        resumeText: '',
        resumePdf: pdf,
        linkedinUrl: 'linkedin.com/in/nina-prado',
        answers: [
          { questionId: 'school-sales', answer: 'Sim' },
          { questionId: 'start', answer: 'Em janeiro' },
          { questionId: 'unknown', answer: 'ignorada' },
        ],
      }),
    )
    expect(response.status).toBe(202)
    const id = await h.applicationIdOf('nina@example.com')
    await h.recruiting.screening.screenPending()
    const call = h.gateway.calls.findLast((c) => c.feature === 'recruiting.screening')
    expect(call?.files).toEqual([{ mediaType: 'application/pdf', data: pdf }])
    expect(call?.prompt).toContain('The resume is the attached PDF.')
    expect(call?.prompt).toContain('https://linkedin.com/in/nina-prado')
    expect(call?.prompt).toContain('Você já vendeu para escolas? -> Sim')
    expect(call?.prompt).not.toContain('ignorada')

    const page = await h.call(people.peopleTeam, 'GET', `/applications/${id}`)
    expect(page.body.form).toEqual({
      linkedinUrl: 'https://linkedin.com/in/nina-prado',
      resumeUrl: `/api/recruiting/applications/${id}/resume`,
      answers: [
        { question: 'Você já vendeu para escolas?', answer: 'Sim' },
        { question: 'Quando você poderia começar?', answer: 'Em janeiro' },
      ],
    })
    const file = await h.app.request(`/api/recruiting/applications/${id}/resume`, {
      headers: { cookie: h.cookie(people.peopleTeam) },
    })
    expect(file.status).toBe(200)
    expect(file.headers.get('content-type')).toBe('application/pdf')
    expect(Buffer.from(await file.arrayBuffer()).toString('base64')).toBe(pdf)
    const anonymous = await h.app.request(`/api/recruiting/applications/${id}/resume`)
    expect(anonymous.status).toBe(401)
  })
})
