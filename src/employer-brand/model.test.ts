import { describe, expect, it } from 'vitest'
import { canonicalUrl, ignored, publishedOn, siteOf, termsSchema } from './model.js'
import { searchSystem } from './prompts.js'

const now = new Date('2026-12-22T12:00:00Z')

describe('mention addresses', () => {
  it('drops tracking, fragments and country hosts so the same post is one mention', () => {
    expect(
      canonicalUrl(
        'http://br.linkedin.com/posts/x-activity-7012345678901234567-ab/?utm_source=share&rcm=1#c',
      ),
    ).toBe('https://www.linkedin.com/posts/x-activity-7012345678901234567-ab')
    expect(canonicalUrl('https://news.example/a?id=2')).toBe('https://news.example/a?id=2')
    expect(canonicalUrl('javascript:alert(1)')).toBeNull()
    expect(canonicalUrl('not a url')).toBeNull()
  })

  it('names the site', () => {
    expect(siteOf('https://www.linkedin.com/posts/x')).toEqual({ source: 'linkedin', site: 'linkedin.com' })
    expect(siteOf('https://notlinkedin.com/x')).toEqual({ source: 'web', site: 'notlinkedin.com' })
  })
})

describe('mention dates', () => {
  it('reads the day from the public id of a LinkedIn post', () => {
    const id = BigInt(Date.UTC(2026, 10, 3, 15)) << 22n
    expect(publishedOn(`https://www.linkedin.com/posts/x-activity-${id}-ab`, null, now)).toBe('2026-11-03')
  })

  it('uses the date of the search result and never guesses', () => {
    expect(publishedOn('https://news.example/a', 'November 5, 2026', now)).toBe('2026-11-05')
    expect(publishedOn('https://news.example/a', '3 days ago', now)).toBeNull()
    expect(publishedOn('https://news.example/a', null, now)).toBeNull()
    expect(publishedOn('https://news.example/a', 'November 5, 2031', now)).toBeNull()
  })
})

describe('terms', () => {
  it('ignores without caring about case or accents', () => {
    expect(ignored('A Árvore Genealógica da família', ['arvore genealogica'])).toBe(true)
    expect(ignored('Trabalhar na empresa', ['árvore genealógica'])).toBe(false)
  })

  it('trims, drops repeated terms and refuses a term that is too short', () => {
    expect(termsSchema.parse({ search: [' Exemplo ', 'exemplo'], ignore: [] }).search).toEqual(['Exemplo'])
    expect(termsSchema.safeParse({ search: ['a'], ignore: [] }).success).toBe(false)
  })
})

describe('the search instructions', () => {
  it('says which company it is and asks for proof when the name is an ordinary word', () => {
    const system = searchSystem('Folha, a paper maker, folha.example')
    expect(system).toContain('The company: Folha, a paper maker, folha.example')
    expect(system).toContain('The bare word is not proof')
  })
})
