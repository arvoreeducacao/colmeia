import type { MergeChanges, MergeItem } from '../core/position-merges.js'
import { plainName } from '../core/positions.js'
import type { Position } from '../core/types.js'
import { effectsKey, effectsOfMove, type PositionUses } from './effects.js'
import {
  type AccessItem,
  type EffectLine,
  everyPackage,
  type MergeInput,
  type MergePreview,
  type Outcome,
} from './model.js'

type Counted = { positionId: string; people: number }

export const itemLabel = ({ name, scope }: Pick<AccessItem, 'name' | 'scope'>) =>
  scope ? `${name} (${scope})` : name

export const packageKey = (items: readonly MergeItem[]) =>
  items
    .map((item) => `${item.systemId}\u0000${item.scope ?? ''}`)
    .sort()
    .join('\u0001')

export const sameIds = (a: readonly string[], b: readonly string[]) =>
  new Set([...a, ...b]).size === new Set(a).size && new Set(a).size === new Set(b).size

export function linesOf(groups: readonly { people: number; names: readonly string[] }[]): EffectLine[] {
  const lines = new Map<string, EffectLine>()
  for (const { people, names } of groups) {
    if (people === 0 || names.length === 0) continue
    const sorted = [...names].sort((a, b) => a.localeCompare(b, 'pt-BR'))
    const key = sorted.join('\u0000')
    const line = lines.get(key)
    if (line) line.people += people
    else lines.set(key, { people, names: sorted })
  }
  return [...lines.values()].sort((a, b) => b.people - a.people)
}

export function packageOutcome(
  members: readonly Counted[],
  access: PositionUses['access'],
  items: readonly AccessItem[],
): Outcome {
  const target = 'target'
  const uses = { access: new Map([...access, [target, items]]), tracks: new Map() }
  const moves = members.map((member) => ({
    people: member.people,
    effects: effectsOfMove(uses, member.positionId, target).access,
  }))
  return {
    gains: linesOf(moves.map(({ people, effects }) => ({ people, names: effects.added.map(itemLabel) }))),
    losses: linesOf(moves.map(({ people, effects }) => ({ people, names: effects.removed.map(itemLabel) }))),
  }
}

export function joinedPackage(positionIds: readonly string[], access: PositionUses['access']): AccessItem[] {
  const items = new Map<string, AccessItem>()
  for (const id of [...positionIds].sort())
    for (const item of access.get(id) ?? []) if (!items.has(item.systemId)) items.set(item.systemId, item)
  return [...items.values()]
}

export function packageOptions(
  members: readonly Counted[],
  access: PositionUses['access'],
): MergePreview['packages'] {
  const ids = members.map((member) => member.positionId)
  const seen = new Set<string>()
  const options: MergePreview['packages'] = []
  const add = (from: string, items: readonly AccessItem[]) => {
    const key = packageKey(items)
    if (seen.has(key)) return
    seen.add(key)
    options.push({ from, systems: items.map(itemLabel), outcome: packageOutcome(members, access, items) })
  }
  for (const id of ids) add(id, access.get(id) ?? [])
  if (options.length < 2) return []
  add(everyPackage, joinedPackage(ids, access))
  return options
}

export function trackOptions(
  members: readonly Counted[],
  tracks: PositionUses['tracks'],
): MergePreview['tracks'] {
  const byTrack = new Map<string, { title: string; positionIds: string[] }>()
  for (const { positionId } of members)
    for (const { id, title } of tracks.get(positionId) ?? []) {
      const track = byTrack.get(id) ?? { title, positionIds: [] }
      track.positionIds.push(positionId)
      byTrack.set(id, track)
    }
  const count = (has: boolean, ids: readonly string[]) =>
    members.reduce((sum, member) => sum + (ids.includes(member.positionId) === has ? member.people : 0), 0)
  return [...byTrack]
    .filter(([, track]) => track.positionIds.length < members.length)
    .map(([id, track]) => ({
      id,
      ...track,
      starts: count(false, track.positionIds),
      stops: count(true, track.positionIds),
    }))
}

export const previewKey = (preview: Omit<MergePreview, 'key' | 'requests'>, uses: PositionUses): string =>
  effectsKey({
    members: preview.members.map((member) => ({
      id: member.id,
      title: member.title,
      level: member.level,
      people: member.people.map((person) => [person.id, person.seniority]),
      access: packageKey(uses.access.get(member.id) ?? []),
      tracks: (uses.tracks.get(member.id) ?? []).map((track) => track.id).sort(),
    })),
  })

export type MissingChoice = 'package' | 'tracks'

export function missingChoice(input: MergeInput, preview: MergePreview): MissingChoice | null {
  if (preview.packages.length > 0 && !preview.packages.some((option) => option.from === input.packageFrom))
    return 'package'
  return preview.tracks.every((track) => input.tracks.some((choice) => choice.id === track.id))
    ? null
    : 'tracks'
}

const bare = (items: readonly AccessItem[]): MergeItem[] =>
  items.map(({ systemId, scope }) => ({ systemId, scope }))

export function changesOf(
  input: MergeInput,
  preview: MergePreview,
  positions: readonly Position[],
  uses: PositionUses,
): MergeChanges {
  const byId = new Map(positions.map((position) => [position.id, position]))
  const kept = byId.get(input.positionId) as Position
  const ids = input.members.map((member) => member.positionId)
  const before = uses.access.get(kept.id) ?? []
  const after =
    preview.packages.length === 0
      ? before
      : input.packageFrom === everyPackage
        ? joinedPackage(ids, uses.access)
        : (uses.access.get(input.packageFrom as string) ?? [])
  const levels = new Set(ids.map((id) => plainName(byId.get(id)?.level ?? '')))
  const separated = input.members.some((member) => member.seniorityId !== null)
  const audiences = new Map<string, string[]>()
  for (const [positionId, tracks] of uses.tracks)
    for (const { id } of tracks) audiences.set(id, [...(audiences.get(id) ?? []), positionId])
  return {
    title: { before: kept.title, after: input.title },
    level: { before: kept.level, after: separated || levels.size > 1 ? null : kept.level },
    members: input.members.map(({ positionId, seniorityId }) => {
      const { title, level } = byId.get(positionId) as Position
      return { positionId, title, level, seniorityId }
    }),
    access: packageKey(before) === packageKey(after) ? null : { before: bare(before), after: bare(after) },
    tracks: preview.tracks.flatMap((track) => {
      const audience = audiences.get(track.id) ?? []
      const keep = input.tracks.find((choice) => choice.id === track.id)?.keep === true
      if (keep === audience.includes(kept.id)) return []
      const rest = audience.filter((id) => id !== kept.id)
      const others = rest.length > 0 ? rest : ids.filter((id) => id !== kept.id).slice(0, 1)
      return [{ trackId: track.id, before: audience, after: keep ? [...rest, kept.id] : others }]
    }),
  }
}
