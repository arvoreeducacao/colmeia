import { describe, expect, it } from 'vitest'
import {
  iconFor,
  leftoversReasons,
  packageDraft,
  packageItems,
  packagePositions,
  subtitle,
  systemIdFor,
  systemSummaries,
} from './board-view.js'
import { boardExample } from './example-data.js'

const row = (id: string) => {
  const found = boardExample.people.find((item) => item.id === id)
  if (!found) throw new Error(`missing ${id}`)
  return found
}

describe('access board view', () => {
  it('says why accesses are left over, by first name', () => {
    expect(leftoversReasons(boardExample)).toBe('Nina mudou de cargo, Tomás saiu')
  })

  it('writes the line under each name', () => {
    expect(subtitle(boardExample, row('p-tomas'))).toEqual({ text: 'saiu em 27 de nov', warn: true })
    expect(subtitle(boardExample, row('p-nina'))).toEqual({ text: 'foi de Atendimento para SDR', warn: true })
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
})
