import { createHash } from 'node:crypto'
import type { AccessItem, Effects, TrackItem } from './model.js'

export type PositionUses = {
  access: ReadonlyMap<string, readonly AccessItem[]>
  tracks: ReadonlyMap<string, readonly TrackItem[]>
  own: ReadonlyMap<string, OwnItems>
}

export type OwnItems = { positionId: string; items: readonly AccessItem[] }

export const accessOf = (
  uses: Pick<PositionUses, 'access' | 'own'>,
  person: { id: string; positionId: string | null },
): readonly AccessItem[] => {
  const own = uses.own.get(person.id)
  if (own && own.positionId === person.positionId) return own.items
  return (person.positionId && uses.access.get(person.positionId)) || []
}

const accessKey = (item: AccessItem) => `${item.systemId}\u0000${item.scope ?? ''}`

function difference<T>(from: readonly T[], to: readonly T[], keyOf: (item: T) => string) {
  const before = new Set(from.map(keyOf))
  const after = new Set(to.map(keyOf))
  return {
    added: to.filter((item) => !before.has(keyOf(item))),
    removed: from.filter((item) => !after.has(keyOf(item))),
  }
}

export const accessChange = (from: readonly AccessItem[], to: readonly AccessItem[]) =>
  difference(from, to, accessKey)

export function effectsOfMove(
  uses: Pick<PositionUses, 'access' | 'tracks'>,
  from: string | null,
  to: string | null,
  today?: readonly AccessItem[],
): Effects {
  const own = <T>(map: ReadonlyMap<string, readonly T[]>, id: string | null) => (id && map.get(id)) || []
  return {
    access: accessChange(today ?? own(uses.access, from), own(uses.access, to)),
    tracks: difference(own(uses.tracks, from), own(uses.tracks, to), (item) => item.id),
  }
}

export const hasEffects = ({ access, tracks }: Effects) =>
  [access.added, access.removed, tracks.added, tracks.removed].some((items) => items.length > 0)

export function effectsKey(effects: unknown): string {
  return createHash('sha256').update(JSON.stringify(effects)).digest('hex')
}
