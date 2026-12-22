import { describe, expect, it } from 'vitest'
import {
  filterPeople,
  grantReasons,
  iconFor,
  isChanging,
  isFiltering,
  laneCounts,
  laneOf,
  leftoversReasons,
  noFilter,
  packageDraft,
  packageItems,
  packagePositions,
  positionsWithoutPackage,
  staffedPositions,
  subtitle,
  systemIdFor,
  systemSummaries,
  systemsHeld,
  todos,
} from './board-view.js'
import { boardExample } from './example-data.js'

const row = (id: string) => {
  const found = boardExample.people.find((item) => item.id === id)
  if (!found) throw new Error(`missing ${id}`)
  return found
}

describe('access board view', () => {
  it('counts an account left to remove as one the person still has', () => {
    expect(systemsHeld(boardExample, row('p-tomas')).map((system) => system.id)).toEqual([
      'github',
      'aws',
      'metabase',
    ])
  })

  it('says why accesses are left over, by first name', () => {
    expect(leftoversReasons(boardExample)).toBe('Nina mudou de cargo, Tomás saiu')
  })

  it('counts the reasons instead of naming everyone when more than three people are listed', () => {
    const people = [
      { id: 'a', name: 'Ana Lima', reason: 'offboarded' as const },
      { id: 'b', name: 'Bia Reis', reason: 'offboarded' as const },
      { id: 'c', name: 'Caio Dias', reason: 'package_changed' as const },
      { id: 'd', name: 'Davi Melo', reason: 'offboarded' as const },
    ]
    const board = { ...boardExample, leftovers: { ...boardExample.leftovers, people } }
    expect(leftoversReasons(board)).toBe('3 pessoas saíram, 1 pessoa teve o pacote mudado')
    expect(
      leftoversReasons({ ...board, leftovers: { ...board.leftovers, people: people.slice(0, 3) } }),
    ).toBe('Ana saiu, Bia saiu, o pacote de Caio mudou')
  })

  it('counts the reasons for grants the same way', () => {
    expect(grantReasons(boardExample)).toBe('Nina mudou de cargo, Otto chega 4 de jan')
    const asking = boardExample.people.map((row, index) => ({
      ...row,
      id: `x-${index}`,
      note: null,
      cells: { ...row.cells, crm: 'add' as const },
    }))
    expect(grantReasons({ ...boardExample, people: asking })).toBe(`${asking.length} pedidos`)
  })

  it('writes the line under each name', () => {
    expect(subtitle(boardExample, row('p-tomas'))).toEqual({ text: 'saiu em 27 de nov', warn: true })
    expect(subtitle(boardExample, row('p-nina'))).toEqual({
      text: 'foi de Atendimento para SDR',
      warn: false,
    })
    expect(subtitle(boardExample, row('p-otto'))).toEqual({ text: 'Dados · chega 4 de jan', warn: false })
    expect(subtitle(boardExample, row('p-lia'))).toEqual({ text: 'SDR', warn: false })
    expect(subtitle(boardExample, { ...row('p-lia'), positionId: null })).toEqual({
      text: 'sem cargo',
      warn: false,
    })
  })

  it('sums each system for the view by system', () => {
    const github = systemSummaries(boardExample).find((system) => system.id === 'github')
    expect(github).toMatchObject({ holders: 3, adding: ['Otto Brandão'], removing: ['Tomás Ribas'] })
  })

  it('lists positions with a package first, then the others, each by title', () => {
    expect(packagePositions(boardExample).map((position) => position.title)).toEqual([
      'Atendimento',
      'Dados',
      'SDR',
      'Design',
      'Engenharia',
    ])
  })

  it('turns a system name into a stable id and guesses a known icon', () => {
    expect(systemIdFor('  Google Workspace ')).toBe('google-workspace')
    expect(systemIdFor('Área de Dados!')).toBe('area-de-dados')
    expect(systemIdFor('!!')).toBe('')
    expect(iconFor('GitHub')).toBe('github-logo')
    expect(iconFor('HubSpot CRM')).toBe('handshake')
    expect(iconFor('Cloudflare')).toBe('shield-check')
    expect(iconFor('PostHog')).toBe('chart-line-up')
    expect(iconFor('Sentry')).toBe('bug')
    expect(iconFor('GlitchTip')).toBe('bug')
    expect(iconFor('Notion')).toBeNull()
  })

  it('drafts a package from the saved one and keeps only the checked systems with a trimmed scope', () => {
    const sdr = boardExample.positions.find((item) => item.title === 'SDR')?.id ?? ''
    const draft = packageDraft(boardExample, sdr)
    expect(draft.google).toEqual({ checked: true, scope: 'e-mail e agenda' })
    expect(draft.github).toEqual({ checked: false, scope: '' })
    const items = packageItems(boardExample, {
      ...draft,
      google: { checked: false, scope: 'e-mail e agenda' },
      github: { checked: true, scope: '  ' },
      slack: { checked: true, scope: ' canais ' },
    })
    expect(items).toContainEqual({ systemId: 'github', scope: null })
    expect(items).toContainEqual({ systemId: 'slack', scope: 'canais' })
    expect(items.some((item) => item.systemId === 'google')).toBe(false)
  })

  it('opens on the people with something to do and filters by name, position and system', () => {
    const names = (filter: Parameters<typeof filterPeople>[1]) =>
      filterPeople(boardExample, filter).map((person) => person.name)
    expect(names(noFilter)).toEqual(['Tomás Ribas', 'Nina Arruda', 'Otto Brandão'])
    expect(names({ ...noFilter, lane: 'all' })).toHaveLength(boardExample.people.length)
    expect(names({ ...noFilter, lane: 'add' })).toEqual(['Nina Arruda', 'Otto Brandão'])
    expect(names({ ...noFilter, lane: 'remove' })).toEqual(['Tomás Ribas', 'Nina Arruda'])
    expect(names({ ...noFilter, lane: 'all', query: ' tomas ' })).toEqual(['Tomás Ribas'])
    expect(names({ ...noFilter, lane: 'all', positionId: 'position-sdr' })).toEqual([
      'Nina Arruda',
      'Lia Fontes',
    ])
    expect(names({ ...noFilter, lane: 'all', systemId: 'aws' })).toEqual(['Tomás Ribas', 'Caio Ventura'])
    expect(names({ ...noFilter, query: 'nina', positionId: 'position-eng' })).toEqual([])
  })

  it('counts each lane with the filters on and falls back to everyone when nothing changes', () => {
    expect(laneCounts(boardExample)).toEqual({ todo: 3, add: 2, remove: 2, all: 6 })
    expect(laneCounts(boardExample, { ...noFilter, systemId: 'crm' })).toEqual({
      todo: 1,
      add: 1,
      remove: 0,
      all: 3,
    })
    const settled = {
      ...boardExample,
      people: boardExample.people.filter((row) => !isChanging(row)),
    }
    expect(laneOf(settled, noFilter)).toBe('all')
    expect(laneOf(boardExample, noFilter)).toBe('todo')
    expect(laneOf(boardExample, { ...noFilter, lane: 'remove' })).toBe('remove')
  })

  it('knows when a filter is on', () => {
    expect(isFiltering(noFilter)).toBe(false)
    expect(isFiltering({ ...noFilter, query: '   ' })).toBe(false)
    expect(isFiltering({ ...noFilter, lane: 'all' })).toBe(false)
    expect(isFiltering({ ...noFilter, systemId: 'crm' })).toBe(true)
    expect(isChanging(row('p-otto'))).toBe(true)
    expect(isChanging(row('p-lia'))).toBe(false)
  })

  it('lists what to do, leftovers first, with who and which systems', () => {
    const list = todos(boardExample)
    expect(list.map((todo) => todo.kind)).toEqual(['leftovers', 'grants', 'unregistered', 'packages'])
    expect(list[0]).toMatchObject({
      count: 4,
      unsure: 1,
      reasons: 'Nina mudou de cargo, Tomás saiu',
      people: [
        { name: 'Tomás', systems: ['GitHub', 'AWS', 'Metabase pelo nome'] },
        { name: 'Nina', systems: ['Backoffice'] },
      ],
    })
    expect(list[1]).toMatchObject({
      count: 5,
      reasons: 'Nina mudou de cargo, Otto chega 4 de jan',
      people: [
        { name: 'Nina', systems: ['CRM'] },
        { name: 'Otto', systems: ['Google', 'Slack', 'GitHub', 'Metabase'] },
      ],
    })
    expect(positionsWithoutPackage(boardExample)).toEqual([
      { id: 'position-design', title: 'Design', people: 1 },
      { id: 'position-eng', title: 'Engenharia', people: 1 },
    ])
    const empty = {
      ...boardExample,
      unregistered: [],
      systems: [],
      packages: [],
      leftovers: { taskIds: [], people: [], accounts: [] },
    }
    const blank = { ...empty, people: empty.people.map((item) => ({ ...item, cells: {}, tasks: {} })) }
    expect(todos(blank)).toEqual([{ kind: 'systems', people: 5 }])
  })

  it('offers only positions somebody holds, by title', () => {
    expect(staffedPositions(boardExample).map((position) => position.label)).toEqual([
      'Dados',
      'Design',
      'Engenharia',
      'SDR',
    ])
  })
})
