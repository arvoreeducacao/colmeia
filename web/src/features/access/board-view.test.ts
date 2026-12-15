import { describe, expect, it } from 'vitest'
import { leftoversReasons, packagePositions, subtitle, systemSummaries } from './board-view.js'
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

  it('lists only positions with a package, by title', () => {
    expect(packagePositions(boardExample).map((position) => position.title)).toEqual([
      'Atendimento',
      'Dados',
      'SDR',
    ])
  })
})
