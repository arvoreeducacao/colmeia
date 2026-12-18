import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fixtureSession } from '../../session/fixture-session.js'
import { SessionProvider } from '../../session/session-context.js'
import { buildNav, navItems } from '../../shell/nav.js'
import { addNote, exampleMemory, type Memory, MemoryWriteError, memorySchema, removeNote } from './api.js'
import { feature } from './feature.js'
import { NeverEnters } from './memory-page.js'
import { dayAndMonth, MemoryPanel, momentText, noteSource } from './memory-panel.js'

const personId = '00000000-0000-4000-8000-000000000301'
const team = exampleMemory(fixtureSession, personId)
const self = exampleMemory(fixtureSession, fixtureSession.person.id)

const render = (memory: Memory) =>
  renderToStaticMarkup(
    <SessionProvider session={fixtureSession}>
      <MemoryRouter>
        <MemoryPanel memory={memory} today="2026-12-18" />
      </MemoryRouter>
    </SessionProvider>,
  )

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('memory screens', () => {
  it('writes the moment from the record in plain words', () => {
    expect(dayAndMonth('2027-03-01')).toBe('1º de março')
    expect(momentText({ kind: 'first_month', since: '2026-12-02' }, '2026-12-18')).toBe(
      'Primeiro mês na empresa: chegou em 2 de dezembro.',
    )
    expect(momentText({ kind: 'probation', until: '2027-03-01' }, '2026-12-18')).toBe(
      'Período de experiência até 1º de março.',
    )
    expect(momentText({ kind: 'tenure', since: '2023-12-04' }, '2026-12-18')).toBe('Na empresa há 3 anos.')
    expect(momentText({ kind: 'team_changed', on: '2026-11-10' }, '2026-12-18')).toBe(
      'Mudou de time em 10 de novembro.',
    )
  })

  it('says where each note came from, naming the author only to the people team', () => {
    const [slack, people] = team.notes
    if (!slack || !people) throw new Error('missing example notes')
    expect(noteSource(slack, 'team')).toBe('Contou à Colmeia no Slack · 4 de dez')
    expect(noteSource(slack, 'self')).toBe('Você contou à Colmeia no Slack · 4 de dez')
    expect(noteSource(people, 'team')).toBe('Anotado por Marta Quintela · 3 de dez')
    expect(noteSource({ ...people, author: null }, 'self')).toBe('Anotado pelo time de Gente · 3 de dez')
  })

  it('shows the groups, the remove action and the composer to the people team', () => {
    const html = render(team)
    expect(html).toContain('Momento')
    expect(html).toContain('Do cadastro')
    expect(html).toContain('Preferências')
    expect(html).toContain('Perfil')
    expect(html).not.toContain('Histórico')
    expect(html).toContain('Remover')
    expect(html).toContain('placeholder="Anote algo para a Colmeia lembrar…"')
    expect(html).toContain('Anotar')
    expect(html).not.toMatch(/<select(?![^>]*aria-hidden="true")/)
  })

  it('talks to the person in the second person and lets them delete', () => {
    const html = render(self)
    expect(html).toContain('Do seu cadastro')
    expect(html).toContain('Apagar')
    expect(html).toContain('placeholder="Conte algo para a Colmeia lembrar…"')
  })

  it('fills the area with the empty text when there are no notes', () => {
    expect(render({ ...team, notes: [] })).toContain('Nenhuma preferência, perfil ou histórico ainda.')
    expect(render({ ...self, notes: [], moment: [] })).toContain('Nenhuma nota além do cadastro.')
  })

  it('lists what never enters', () => {
    const html = renderToStaticMarkup(<NeverEnters />)
    expect(html).toContain('O que nunca entra')
    expect(html).toContain('Salário e remuneração')
  })

  it('puts the page in the Me menu', () => {
    const nav = buildNav([feature], fixtureSession)
    expect(navItems(nav, 'me').map((item) => item.label)).toEqual(['O que a Colmeia sabe'])
    expect(memorySchema.parse(team).notes).toHaveLength(3)
  })

  it('tells a refused note apart from a failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: 'memory_refused', reason: 'health' }, 422)),
    )
    await expect(addNote(personId, 'moment', 'Está de atestado')).rejects.toEqual(
      new MemoryWriteError('memory_refused'),
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ error: 'boom' }, 500)),
    )
    await expect(removeNote(personId, 'note')).rejects.toEqual(new MemoryWriteError('failed'))
  })
})
