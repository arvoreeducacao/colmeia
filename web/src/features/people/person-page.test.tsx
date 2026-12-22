import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { Role } from '../../../../src/core/types.js'
import { examplePeopleIds } from '../../../../src/org/fixtures.js'
import { exampleProfileData } from '../../../../src/profile/fixtures.js'
import { loadProfile, type Profile } from '../../../../src/profile/profile.js'
import { inMemoryProfileSource } from '../../../../src/profile/source.js'
import { renderSignedIn } from '../../app/test-render.js'
import { fixtureSession } from '../../session/fixture-session.js'
import { feature } from './feature.js'
import { tenure } from './format.js'
import { PersonContent, type PersonTab, statusChips, tabsOf } from './person-page.js'
import { fieldValue } from './personal-tab.js'

const today = '2026-12-15'
const id = (key: string) => examplePeopleIds[key] as string

async function profileOf(subject: string, viewer: string, roles: Role[] = ['employee']): Promise<Profile> {
  const profile = await loadProfile({
    source: inMemoryProfileSource(exampleProfileData),
    viewer: { personId: id(viewer), roles },
    personId: id(subject),
    today,
  })
  if (!profile) throw new Error('missing example profile')
  return profile
}

const render = (profile: Profile, tab?: PersonTab) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <PersonContent profile={profile} today={today} tab={tab} />
    </MemoryRouter>,
  )

describe('person page', () => {
  it('shows the name, position and team, with a path back to Pessoas', async () => {
    const html = render(await profileOf('lara', 'diego'))
    expect(html).toContain(
      '<p class="e-model-eyebrow">Base · Pessoa</p><h1 class="e-model-title">Lara Seixas</h1>',
    )
    expect(html).toContain('<p class="pp-hero-meta"><span>Engenheira de Software · Engenharia</span></p>')
    expect(html).toContain('href="/people" data-discover="true">Pessoas</a>')
    expect(html).toContain('<span aria-current="page">Lara Seixas</span>')
  })

  it('shows general facts with the leader link, the work email and the time at the company', async () => {
    const html = render(await profileOf('lara', 'diego'))
    expect(html).toContain(`href="/people/${id('igor')}" data-discover="true">Igor Pacheco</a>`)
    expect(html).toContain('href="mailto:lara@example.com"')
    expect(html).toContain('<dt>Início</dt><dd>1 de fevereiro de 2024</dd>')
    expect(html).toContain('<dt>Tempo de casa</dt><dd>2 anos e 10 meses</dd>')
  })

  it('shows a colleague one plain page, with no tab and only general history', async () => {
    const html = render(await profileOf('lara', 'diego'))
    expect(html).not.toContain('role="tab"')
    expect(html).not.toContain('Dados pessoais')
    expect(html).not.toContain('Remuneração')
    expect(html).not.toContain('desenvolvimento')
    expect(html).toContain('Admissão concluída')
    expect(html).not.toContain('Folga de 1 dia aprovada')
  })

  it('gives each viewer the tabs they can open', async () => {
    expect(tabsOf(await profileOf('lara', 'diego'))).toEqual([])
    expect(tabsOf(await profileOf('lara', 'igor'))).toEqual(['summary', 'journey'])
    expect(tabsOf(await profileOf('lara', 'marta', ['employee', 'people_team']))).toEqual([
      'summary',
      'journey',
      'data',
    ])
    const everything = ['summary', 'journey', 'data', 'pay']
    expect(tabsOf(await profileOf('lara', 'joana', ['employee', 'payroll']))).toEqual(everything)
    expect(tabsOf(await profileOf('lara', 'lara'))).toEqual(everything)
  })

  it('gives the leader the development history and marks the relation', async () => {
    const html = render(await profileOf('lara', 'igor'), 'journey')
    expect(html).toContain('<span class="pp-relation">Você lidera</span>')
    expect(html).toContain(
      '1:1 com o Igor, com resultado e combinado<span class="pp-tier">desenvolvimento</span>',
    )
    expect(html).not.toContain('Dados pessoais')
  })

  it('opens the summary when the address asks for a tab the viewer does not have', async () => {
    const html = render(await profileOf('lara', 'igor'), 'pay')
    expect(html).toContain('<dt>Tempo de casa</dt>')
    expect(html).not.toContain('Remuneração')
  })

  it('shows the people team that the person is on leave', async () => {
    expect(render(await profileOf('hugo', 'marta', ['employee', 'people_team']))).toContain(
      '<span class="pp-state"><span class="e-dot warn" aria-hidden="true"></span>Em afastamento</span>',
    )
  })

  it('lists the leaders above and the team below with links', async () => {
    const html = render(await profileOf('igor', 'diego'))
    expect(html).toContain(`href="/people/${id('henrique')}"`)
    expect(html).toContain(`href="/people/${id('teresa')}"`)
    expect(html).toContain('<span class="pp-h-meta e-num">3 pessoas abaixo</span>')
    expect(html).toContain(`href="/people/${id('yasmin')}"`)
  })

  it('says when there is no history yet', async () => {
    expect(render(await profileOf('igor', 'diego'))).toContain('Nada registrado ainda.')
  })

  it('marks arrivals and people who left', async () => {
    expect(statusChips(await profileOf('elisa', 'marta'))).toEqual(['Chega 21 de dez'])
    expect(statusChips(await profileOf('fabio', 'marta'))).toEqual(['Saiu em 30 de novembro de 2026'])
  })

  it('formats birth dates and Brazilian phones and leaves other values as they are', () => {
    expect(fieldValue({ field: 'birth_date', value: '1997-09-03' })).toBe('3 de setembro de 1997')
    expect(fieldValue({ field: 'phone', value: null })).toBeNull()
    expect(fieldValue({ field: 'phone', value: '+5511900000201' })).toBe('+55 (11) 90000-0201')
    expect(fieldValue({ field: 'phone', value: '+551133330201' })).toBe('+55 (11) 3333-0201')
    expect(fieldValue({ field: 'phone', value: '+14155550100' })).toBe('+14155550100')
    expect(fieldValue({ field: 'phone', value: '(11) 90000-0201' })).toBe('+55 (11) 90000-0201')
    expect(fieldValue({ field: 'phone', value: '11900000201' })).toBe('+55 (11) 90000-0201')
    expect(fieldValue({ field: 'phone', value: '5511900000201' })).toBe('+55 (11) 90000-0201')
    expect(fieldValue({ field: 'phone', value: '55912345678' })).toBe('+55 (55) 91234-5678')
    expect(fieldValue({ field: 'phone', value: '12345' })).toBe('12345')
    expect(fieldValue({ field: 'phone', value: '01187654321' })).toBe('01187654321')
    expect(fieldValue({ field: 'phone', value: '(00) 12345-6789' })).toBe('(00) 12345-6789')
  })

  it('opens at /people/:personId', () => {
    expect(renderSignedIn(`/people/${id('lara')}`, fixtureSession, [feature])).toContain(
      'Carregando a pessoa',
    )
  })

  it('loads in the shape of the page, with the hero, the facts and the leaders column', () => {
    const html = renderSignedIn(`/people/${id('lara')}`, fixtureSession, [feature])
    expect(html).toContain('class="pp-page"')
    expect(html).toContain('pp-bone-avatar')
    expect(html.match(/pp-fact pp-bone-lines/g)).toHaveLength(6)
    expect(html).toContain('pp-side sk-bones')
    expect(html).not.toContain('sk-person')
  })
})

describe('tenure', () => {
  it('counts whole years and months', () => {
    expect(tenure('2024-02-01', '2026-12-15')).toBe('2 anos e 10 meses')
    expect(tenure('2026-01-20', '2026-12-15')).toBe('10 meses')
    expect(tenure('2025-12-15', '2026-12-15')).toBe('1 ano')
    expect(tenure('2026-12-01', '2026-12-15')).toBe('menos de 1 mês')
  })
})
