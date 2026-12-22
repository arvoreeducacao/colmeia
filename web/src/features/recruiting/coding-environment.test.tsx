import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { buildExampleActivity } from './api/example-coding.js'
import { codingActivitySchema, codingEnvironmentSchema } from './api/schemas.js'
import { CodingEnvironmentView, kindOf } from './coding-environment-page.js'

const now = new Date(2026, 11, 15, 15, 0)
const entries = codingActivitySchema.parse({ entries: buildExampleActivity(now, 'Ana Reis') }).entries
const environment = codingEnvironmentSchema.parse({
  ready: true,
  open: 2,
  ai: { last: { at: new Date(2026, 11, 15, 14, 50).toISOString(), ok: true }, spentUsd: 50, limitUsd: 200 },
})

const page = (url = '/', view = environment, list = entries) =>
  renderToStaticMarkup(
    <MemoryRouter initialEntries={[url]}>
      <CodingEnvironmentView environment={view} entries={list} now={now} />
    </MemoryRouter>,
  )

describe('coding environment', () => {
  it('shows the state of the rooms, the AI and the month', () => {
    const html = page()
    expect(html).toContain('Ligado')
    expect(html).toContain('2 provas abertas')
    expect(html).toContain('Respondendo')
    expect(html).toContain('25% de')
    const off = page('/', { ...environment, ready: false, ai: { ...environment.ai, last: null } })
    expect(off).toContain('Desligado')
    expect(off).toContain('Sem uso ainda')
  })

  it('lists who did what, and links an interview to its room', () => {
    const html = page()
    expect(html).toContain('Ana Reis')
    expect(html).toContain('publicou o desafio')
    expect(html).toContain('salvou o kit')
    expect(html).toMatch(/href="\/assessments\/coding\/live\/[^"]+"[^>]*>Rafael Nunes/)
    expect(page('/', environment, [])).toContain('Nada registrado ainda.')
  })

  it('filters by kind and by text', () => {
    expect(entries.map((entry) => kindOf(entry.action))).toEqual([
      'interviews',
      'challenges',
      'challenges',
      'kit',
    ])
    expect(page('/?kind=kit')).toContain('1 ação')
    expect(page('/?q=fila')).toContain('2 ações')
  })
})
