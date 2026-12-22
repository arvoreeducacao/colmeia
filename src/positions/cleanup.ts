import { isSelectable, plainName } from '../core/positions.js'
import type { Position, Seniority } from '../core/types.js'
import { readSeniority, titleWithoutSeniority } from './seniority-words.js'

export type SeparableGroup = {
  positionId: string
  title: string
  positionIds: string[]
  marked: ReadonlySet<string>
  unclear: boolean
}

export function groupsToSeparate(
  positions: readonly Position[],
  seniorities: readonly Seniority[],
  holders: (positionId: string) => number,
): SeparableGroup[] {
  const byBase = new Map<string, Position[]>()
  for (const position of positions.filter(isSelectable)) {
    const base = plainName(titleWithoutSeniority(position.title))
    byBase.set(base, [...(byBase.get(base) ?? []), position])
  }
  return [...byBase]
    .flatMap(([base, members]) => {
      const readings = members.map((member) => ({ member, ...readSeniority(member, seniorities) }))
      const marked = new Set(readings.filter((item) => item.marked).map((item) => item.member.id))
      if (marked.size === 0) return []
      const named = members.filter((member) => plainName(member.title) === base)
      const [kept] = [...(named.length > 0 ? named : members)].sort((a, b) => holders(b.id) - holders(a.id))
      const title = titleWithoutSeniority((kept as Position).title)
      return [
        {
          positionId: (kept as Position).id,
          title,
          positionIds: members.map((member) => member.id),
          marked,
          unclear:
            readings.some((item) => item.unclear) ||
            readSeniority({ title, level: null }, seniorities).marked,
        },
      ]
    })
    .sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'))
}
