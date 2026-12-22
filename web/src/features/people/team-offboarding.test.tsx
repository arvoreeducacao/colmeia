import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { exampleOrg, examplePeopleIds } from '../../../../src/org/fixtures.js'
import { buildMyTeam } from '../../../../src/profile/team.js'
import { MyTeamContent, togglePick } from './my-team-page.js'
import { MAX_OFFBOARDINGS, outcomeLines, requestOffboardings } from './team-offboarding.js'

const today = '2026-12-15'
const id = (key: string) => examplePeopleIds[key] as string

describe('offboarding from my team', () => {
  it('adds and removes people and stops at the batch limit', () => {
    expect(togglePick([], 'a')).toEqual(['a'])
    expect(togglePick(['a', 'b'], 'a')).toEqual(['b'])
    const full = Array.from({ length: MAX_OFFBOARDINGS }, (_, index) => `p${index}`)
    expect(togglePick(full, 'extra')).toEqual(full)
  })

  it('shows a checkbox on each card only while picking, never for who is still arriving', () => {
    const team = buildMyTeam({ ...exampleOrg, viewerId: id('igor'), today })
    const render = (chosen?: string[]) =>
      renderToStaticMarkup(
        <MemoryRouter>
          <MyTeamContent
            team={team}
            viewerId={id('igor')}
            today={today}
            picking={chosen ? { chosen, toggle: () => undefined } : undefined}
          />
        </MemoryRouter>,
      )
    expect(render()).not.toContain('mt-card-pick')
    const members = team.sections.flatMap((section) => section.people)
    const settled = members.filter((member) => member.group !== 'arriving')
    const first = settled[0]
    if (!first) throw new Error('the example team has nobody')
    const html = render([first.id])
    expect(html.match(/role="checkbox"/g)?.length).toBe(settled.length)
    expect(html).toContain(`Escolher ${first.name}`)
    expect(html).toContain('aria-checked="true"')
    expect(html).toContain('mt-card is-picking is-pickable is-picked')
    const row = html.slice(html.indexOf('aria-checked="true"'))
    expect(row.indexOf('mt-card-pick')).toBeLessThan(row.indexOf('mt-card-text'))
    expect(html.match(/mt-card-pick/g)?.length).toBe(members.length)
    expect(html).not.toContain('href="/me/team/')
  })

  it('says how many were asked and who was left out', () => {
    expect(outcomeLines({ at: '10:15', created: 2, failedNames: ['Rui Prado'] })).toEqual([
      'Pediu 2 desligamentos às 10:15. Você recebe cada passo no Slack.',
      'Não deu para pedir: Rui Prado. Só quem responde a você entra.',
    ])
    expect(outcomeLines({ at: '10:15', created: 1, failedNames: [] })).toEqual([
      'Pediu 1 desligamento às 10:15. Você recebe cada passo no Slack.',
    ])
  })

  it('posts the people and the reason in one request', async () => {
    const fetcher = vi.fn(async () =>
      Response.json({ created: [{ personId: 'a', requestId: 'r' }], failed: [] }, { status: 201 }),
    )
    const result = await requestOffboardings(
      ['a'],
      'Fim do projeto',
      '2027-01-29',
      fetcher as unknown as typeof fetch,
    )
    expect(result.created).toHaveLength(1)
    const [path, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit]
    expect(path).toBe('/api/offboarding/requests')
    expect(JSON.parse(String(init.body))).toEqual({
      personIds: ['a'],
      text: 'Fim do projeto',
      lastDay: '2027-01-29',
    })
  })
})
