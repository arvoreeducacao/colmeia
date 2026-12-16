import { describe, expect, it } from 'vitest'
import { COMPANY_GROUP, groupCounts, shownGroups } from './groups.js'

const teams = [
  { id: 'eng', parentId: null },
  { id: 'eng-a', parentId: 'eng' },
  { id: 'eng-b', parentId: 'eng' },
  { id: 'sales', parentId: null },
]

const members = (entries: [string | null, number][]) => new Map(entries)

describe('aggregate groups', () => {
  it('counts each team with everything below it, and the company with everyone', () => {
    const counts = groupCounts(
      teams,
      members([
        ['eng-a', 5],
        ['eng', 2],
        [null, 1],
        ['gone', 1],
      ]),
    )
    expect(Object.fromEntries(counts.map((group) => [group.key, group.count]))).toEqual({
      [COMPANY_GROUP]: 9,
      eng: 7,
      'eng-a': 5,
      'eng-b': 0,
      sales: 0,
    })
  })

  it('shows every group of five or more when the groups add up', () => {
    const shown = shownGroups(
      teams,
      members([
        ['eng-a', 6],
        ['eng-b', 5],
        ['sales', 5],
      ]),
    )
    expect([...shown].sort()).toEqual([COMPANY_GROUP, 'eng', 'eng-a', 'eng-b', 'sales'].sort())
  })

  it('hides a group below five and the sibling whose difference from the parent would show it', () => {
    const shown = shownGroups(
      teams,
      members([
        ['eng-a', 6],
        ['eng-b', 4],
        ['sales', 5],
      ]),
    )
    expect([...shown].sort()).toEqual([COMPANY_GROUP, 'eng', 'sales'].sort())
  })

  it('also hides the smallest group when the rest of its parent would show fewer than five people', () => {
    const shown = shownGroups(
      teams,
      members([
        ['eng-a', 6],
        ['eng-b', 5],
        ['eng', 2],
      ]),
    )
    expect([...shown].sort()).toEqual([COMPANY_GROUP, 'eng', 'eng-a'].sort())
  })

  it('keeps hiding until no difference between groups shows fewer than five people', () => {
    const shown = shownGroups(
      teams,
      members([
        ['eng-a', 5],
        ['eng-b', 5],
        ['eng', 2],
        ['sales', 3],
        [null, 1],
      ]),
    )
    expect([...shown].sort()).toEqual([COMPANY_GROUP, 'eng-b'].sort())
  })

  it('shows nothing when the whole company has fewer than five people', () => {
    expect(shownGroups(teams, members([['eng-a', 4]])).size).toBe(0)
  })
})
