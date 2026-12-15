import { describe, expect, it } from 'vitest'
import { isGlassdoorHost, parseGlassdoorAlert, senderDomain } from './glassdoor.js'
import { type InboundEmail, inboundEmailSchema } from './types.js'

const email = (overrides: Partial<InboundEmail>): InboundEmail =>
  inboundEmailSchema.parse({
    messageId: '<alert-1@mail.example>',
    from: 'Glassdoor <noreply@glassdoor.com>',
    subject: 'You have a new review on Glassdoor',
    text: '',
    receivedAt: '2026-12-15T10:00:00Z',
    ...overrides,
  })

const singleReview = email({
  text: [
    'Colmeia Exemplo has a new review.',
    '★★★★☆ "Great team, fast pace"',
    'Current Employee - SDR',
    'Read the review: https://www.glassdoor.com/Reviews/Employee-Review-Colmeia-Exemplo-RVW90000001.htm?utm_source=alert',
    'Manage alerts: https://www.glassdoor.com/member/account/settings',
  ].join('\n'),
})

describe('glassdoor alert parsing', () => {
  it('reads a single employee review with stars, title and link', () => {
    expect(parseGlassdoorAlert(singleReview)).toEqual({
      key: 'glassdoor:90000001',
      source: 'glassdoor',
      kind: 'employee_review',
      count: 1,
      rating: 4,
      title: 'Great team, fast pace',
      url: 'https://www.glassdoor.com/Reviews/Employee-Review-Colmeia-Exemplo-RVW90000001.htm?utm_source=alert',
      receivedAt: '2026-12-15T10:00:00Z',
    })
  })

  it('reads a Portuguese interview review with a numeric rating from the html body', () => {
    const alert = parseGlassdoorAlert(
      email({
        from: 'Glassdoor <alertas@mail.glassdoor.com.br>',
        subject: 'Nova avaliação de entrevista',
        html: '<p>Nota 3,5 de 5</p><p>&quot;Processo rápido e claro&quot;</p><a href="https://www.glassdoor.com.br/Entrevista/Colmeia-RVW90000002.htm?a=1&amp;b=2">Ler</a>',
      }),
    )
    expect(alert).toMatchObject({
      key: 'glassdoor:90000002',
      kind: 'interview_review',
      rating: 3.5,
      title: 'Processo rápido e claro',
      url: 'https://www.glassdoor.com.br/Entrevista/Colmeia-RVW90000002.htm?a=1&b=2',
    })
  })

  it('counts a digest with several reviews and leaves rating and title out', () => {
    const alert = parseGlassdoorAlert(
      email({
        subject: '3 new reviews this week',
        text: [
          '★★★★★ "Loved it" https://www.glassdoor.com/Reviews/x-RVW90000003.htm',
          '★★☆☆☆ "Not for me" https://www.glassdoor.com/Reviews/x-RVW90000004.htm',
          '★★★☆☆ "Okay" https://www.glassdoor.com/Reviews/x-RVW90000005.htm',
        ].join('\n'),
      }),
    )
    expect(alert).toMatchObject({
      key: 'glassdoor:90000003,90000004,90000005',
      count: 3,
      rating: null,
      title: null,
      url: 'https://www.glassdoor.com/Reviews/x-RVW90000003.htm',
    })
  })

  it('falls back to the message id when the email has no review id', () => {
    const alert = parseGlassdoorAlert(email({ text: 'You have new reviews. Sign in to read them.' }))
    expect(alert).toMatchObject({ key: 'email:<alert-1@mail.example>', count: 1, url: null, rating: null })
  })

  it('ignores mail that is not from glassdoor or that the provider could not verify', () => {
    expect(parseGlassdoorAlert({ ...singleReview, from: 'Glassdoor <noreply@glassdoor.ev.co>' })).toBeNull()
    expect(parseGlassdoorAlert({ ...singleReview, from: 'someone@example.com' })).toBeNull()
    expect(parseGlassdoorAlert({ ...singleReview, senderVerified: false })).toBeNull()
  })

  it('ignores glassdoor mail that is not about reviews', () => {
    expect(
      parseGlassdoorAlert(email({ subject: 'Your weekly job matches', text: 'Jobs you may like: SDR' })),
    ).toBeNull()
  })

  it('drops links that do not point to glassdoor', () => {
    const alert = parseGlassdoorAlert(
      email({ text: 'New review "Nice" https://glassdoor.com.attacker.example/Reviews/RVW90000006.htm' }),
    )
    expect(alert).toMatchObject({ url: null, key: 'email:<alert-1@mail.example>' })
  })
})

describe('glassdoor domains', () => {
  it('reads the sender domain with or without a display name', () => {
    expect(senderDomain('Glassdoor <NoReply@Glassdoor.com>')).toBe('glassdoor.com')
    expect(senderDomain('noreply@glassdoor.com.br')).toBe('glassdoor.com.br')
    expect(senderDomain('no address')).toBeNull()
  })

  it('accepts only glassdoor domains and their subdomains', () => {
    expect(isGlassdoorHost('www.glassdoor.com')).toBe(true)
    expect(isGlassdoorHost('glassdoor.co.uk')).toBe(true)
    expect(isGlassdoorHost('notglassdoor.com')).toBe(false)
    expect(isGlassdoorHost('glassdoor.com.attacker.example')).toBe(false)
  })
})
