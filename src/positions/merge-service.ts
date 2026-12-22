import type { Db } from '../core/catalog.js'
import {
  MergeError,
  type MergeItem,
  type MergeMove,
  type MergeOwnPackage,
  type PositionMerge,
  type PositionMerges,
} from '../core/position-merges.js'
import type { CoreStore } from '../core/store.js'
import type { Person, Position, Seniority } from '../core/types.js'
import { groupsToSeparate } from './cleanup.js'
import { accessOf, effectsKey, type PositionUses } from './effects.js'
import {
  changesOf,
  itemLabel,
  linesOf,
  type MissingChoice,
  missingChoice,
  packageKey,
  packageOptions,
  packageOutcome,
  previewKey,
  sameIds,
  trackOptions,
} from './merge.js'
import type {
  AccessItem,
  CleanupGroup,
  MergeInput,
  MergePreview,
  MergeRecord,
  TrackItem,
  UndoPreview,
} from './model.js'
import { suggestSeniority } from './seniority-words.js'

export type MergeDeps = {
  core: Pick<CoreStore, 'listPeople' | 'listPositions' | 'listSeniorities' | 'announce'>
  merges: PositionMerges
  uses: () => Promise<PositionUses>
  openRequests: (positionIds: readonly string[]) => Promise<number>
  writePackage: (db: Db, item: { positionId: string; items: MergeItem[] }) => Promise<void>
  writeOwnPackages: (db: Db, change: { personIds: string[]; own: MergeOwnPackage[] }) => Promise<void>
  writeTrackPositions: (db: Db, trackId: string, positionIds: readonly string[]) => Promise<void>
}

export class MergeRefused extends Error {
  constructor(
    readonly code: 'changed' | 'unknown_position' | 'unknown_seniority' | 'choice_needed',
    readonly choice: MissingChoice | null = null,
  ) {
    super(code)
    this.name = 'MergeRefused'
  }
}

type Facts = { people: Person[]; positions: Position[]; seniorities: Seniority[]; uses: PositionUses }

const works = (person: Person) => person.status !== 'offboarded'
const shownName = (person: Person) => person.preferredName ?? person.name

export class MergeService {
  constructor(private readonly deps: MergeDeps) {}

  async preview(positionIds: readonly string[]): Promise<MergePreview> {
    return this.previewOf(await this.facts(), positionIds)
  }

  async cleanup(): Promise<CleanupGroup[]> {
    const facts = await this.facts()
    const holders = (positionId: string) =>
      facts.people.filter((person) => works(person) && person.positionId === positionId).length
    return groupsToSeparate(facts.positions, facts.seniorities, holders).map((group) => {
      const { key, members, packages, tracks } = this.look(facts, group.positionIds)
      return {
        key,
        positionId: group.positionId,
        title: group.title,
        members: members.map(({ id, title, level, seniorityId, people }) => ({
          id,
          title,
          level,
          marked: group.marked.has(id),
          seniorityId,
          people: people.length,
          receiving: people.filter((person) => person.seniority === null).length,
        })),
        choice: group.unclear
          ? 'seniority'
          : packages.length > 0
            ? 'package'
            : tracks.length > 0
              ? 'tracks'
              : null,
      }
    })
  }

  async merge(input: MergeInput, by: string): Promise<string> {
    const facts = await this.facts()
    const ids = input.members.map((member) => member.positionId)
    const preview = await this.previewOf(facts, ids)
    if (preview.key !== input.key) throw new MergeRefused('changed')
    const kept = preview.members.find((member) => member.id === input.positionId)
    if (!kept || kept.archived) throw new MergeRefused('unknown_position')
    const open = new Set(facts.seniorities.filter((item) => !item.archived).map((item) => item.id))
    if (input.members.some(({ seniorityId }) => seniorityId !== null && !open.has(seniorityId)))
      throw new MergeRefused('unknown_seniority')
    const missing = missingChoice(input, preview)
    if (missing) throw new MergeRefused('choice_needed', missing)
    const changes = changesOf(input, preview, facts.positions, facts.people.filter(works), facts.uses)
    const { positionId } = input
    const mergeId = await this.deps.merges.apply({ positionId, changes, by }, async (db) => {
      if (changes.access) await this.deps.writePackage(db, { positionId, items: changes.access.after })
      const { before = [], after = [] } = changes.own ?? {}
      if (before.length + after.length > 0)
        await this.deps.writeOwnPackages(db, { personIds: before.map((own) => own.personId), own: after })
      for (const track of changes.tracks) await this.deps.writeTrackPositions(db, track.trackId, track.after)
    })
    await this.announceHolders([positionId])
    return mergeId
  }

  async records(): Promise<MergeRecord[]> {
    const [merges, people] = await Promise.all([this.deps.merges.list(), this.deps.core.listPeople()])
    const names = new Map(people.map((person) => [person.id, shownName(person)]))
    const nameOf = (id: string | null) => (id ? (names.get(id) ?? null) : null)
    return Promise.all(
      merges.map(async (merge) => ({
        id: merge.id,
        title: merge.changes.title.after,
        members: merge.changes.members.map(({ title, level }) => ({ title, level })),
        people: merge.people,
        by: nameOf(merge.mergedBy),
        at: merge.mergedAt,
        undone: merge.undoneAt ? { by: nameOf(merge.undoneBy), at: merge.undoneAt } : null,
        covered: merge.undoneAt ? false : await this.deps.merges.isCovered(merge),
      })),
    )
  }

  async undoPreview(mergeId: string): Promise<UndoPreview> {
    return (await this.undoFacts(mergeId)).preview
  }

  async undo(mergeId: string, accepted: string, by: string): Promise<void> {
    const { merge, preview, uses, tracks, own } = await this.undoFacts(mergeId)
    if (preview.key !== accepted) throw new MergeRefused('changed')
    const { positionId, changes } = merge
    await this.deps.merges.undo(merge, by, async (db) => {
      if (changes.access && !preview.keepsPackage)
        await this.deps.writePackage(db, { positionId, items: changes.access.before })
      await this.deps.writeOwnPackages(db, own)
      for (const track of tracks) await this.deps.writeTrackPositions(db, track.trackId, track.positionIds)
    })
    await this.announceHolders([...uses.members, positionId])
  }

  private async facts(): Promise<Facts> {
    const { core } = this.deps
    const [people, positions, seniorities, uses] = await Promise.all([
      core.listPeople(),
      core.listPositions(),
      core.listSeniorities(),
      this.deps.uses(),
    ])
    return { people, positions, seniorities, uses }
  }

  private async previewOf(facts: Facts, positionIds: readonly string[]): Promise<MergePreview> {
    const seen = this.look(facts, positionIds)
    const ids = seen.members.map((member) => member.id)
    return { ...seen, requests: ids.length > 0 ? await this.deps.openRequests(ids) : 0 }
  }

  private look(facts: Facts, positionIds: readonly string[]): Omit<MergePreview, 'requests'> {
    const ids = [...new Set(positionIds)]
    const byId = new Map(facts.positions.map((position) => [position.id, position]))
    const members = ids.map((id) => {
      const position = byId.get(id)
      if (!position || position.mergedInto) throw new MergeRefused('unknown_position')
      const holders = facts.people.filter((person) => person.positionId === id)
      return {
        id,
        title: position.title,
        level: position.level,
        archived: position.archived === true,
        systems: (facts.uses.access.get(id) ?? []).map(itemLabel),
        seniorityId: suggestSeniority(position, facts.seniorities),
        people: holders.filter(works).map((person) => ({
          id: person.id,
          name: shownName(person),
          seniority: person.seniorityName ?? null,
        })),
        left: holders.filter((person) => !works(person)).length,
      }
    })
    const counted = members.map((member) => ({ positionId: member.id, people: member.people.length }))
    const holders = facts.people
      .filter((person) => works(person) && person.positionId && ids.includes(person.positionId))
      .map((person) => ({ people: 1, items: accessOf(facts.uses, person) }))
    const preview = {
      members,
      packages: packageOptions(ids, holders, facts.uses.access),
      tracks: trackOptions(counted, facts.uses.tracks),
    }
    return { ...preview, key: previewKey(preview, facts.uses) }
  }

  private async undoFacts(mergeId: string) {
    const merge = await this.deps.merges.get(mergeId)
    if (merge.undoneAt) throw new MergeError('already_undone')
    if (await this.deps.merges.isCovered(merge)) throw new MergeError('later_merge')
    const [facts, moves] = await Promise.all([this.facts(), this.deps.merges.moves(mergeId)])
    const { positionId, changes } = merge
    const byPerson = new Map<string, MergeMove>(moves.map((move) => [move.personId, move]))
    const holders = facts.people.filter((person) => person.positionId === positionId && works(person))
    const targetOf = (person: Person) => byPerson.get(person.id)?.fromPositionId ?? positionId
    const returning = holders.filter((person) => targetOf(person) !== positionId)
    const now = facts.uses.access.get(positionId) ?? []
    const keepsPackage = changes.access !== null && packageKey(now) !== packageKey(changes.access.after)
    const restored = this.restoredPackage(merge, facts.uses, keepsPackage)
    const tracks = this.restoredTracks(merge, facts.uses)
    const ownOf = (person: Person) => this.ownAfterUndo(merge, person, targetOf(person), facts.uses)
    const preview = {
      returning: returning.map((person) => ({ id: person.id, name: shownName(person) })),
      staying: moves.filter(
        (move) =>
          move.fromPositionId !== positionId &&
          facts.people.some(
            (person) => person.id === move.personId && works(person) && person.positionId !== positionId,
          ),
      ).length,
      separated: holders.filter((person) => {
        const move = byPerson.get(person.id)
        return move && move.fromSeniorityId === null && (person.seniorityId ?? null) === move.toSeniorityId
          ? move.toSeniorityId !== null
          : false
      }).length,
      access: this.accessAfterUndo(
        holders.map((person) => {
          const target = targetOf(person)
          const items = target === positionId ? restored : (facts.uses.access.get(target) ?? [])
          return { now: accessOf(facts.uses, person), after: ownOf(person)?.items ?? items }
        }),
      ),
      tracks: this.tracksAfterUndo(holders.map(targetOf), positionId, tracks, facts.uses),
      keepsPackage,
    }
    return {
      merge,
      tracks,
      own: {
        personIds: holders.map((person) => person.id),
        own: holders.flatMap((person) => ownOf(person) ?? []),
      },
      uses: { members: changes.members.map((member) => member.positionId) },
      preview: { ...preview, key: effectsKey(preview) },
    }
  }

  private restoredPackage(merge: PositionMerge, uses: PositionUses, keepsPackage: boolean): AccessItem[] {
    const now = [...(uses.access.get(merge.positionId) ?? [])]
    if (!merge.changes.access || keepsPackage) return now
    return this.named(merge.changes.access.before, uses)
  }

  private restoredTracks(merge: PositionMerge, uses: PositionUses) {
    const audiences = new Map<string, string[]>()
    for (const [positionId, items] of uses.tracks)
      for (const { id } of items) audiences.set(id, [...(audiences.get(id) ?? []), positionId])
    return merge.changes.tracks.flatMap(({ trackId, before, after }) => {
      const now = audiences.get(trackId)
      if (!now) return []
      if (sameIds(now, after)) return [{ trackId, positionIds: before }]
      const had = before.includes(merge.positionId)
      if (had === now.includes(merge.positionId)) return []
      const next = had ? [...now, merge.positionId] : now.filter((id) => id !== merge.positionId)
      return next.length > 0 ? [{ trackId, positionIds: next }] : []
    })
  }

  private ownAfterUndo(
    merge: PositionMerge,
    person: Person,
    target: string,
    uses: PositionUses,
  ): (MergeOwnPackage & { items: AccessItem[] }) | null {
    const { before = [], after = [] } = merge.changes.own ?? {}
    const now = uses.own.get(person.id)
    const written = after.find((own) => own.personId === person.id)
    if (
      now?.positionId === person.positionId &&
      !(written && packageKey(written.items) === packageKey(now.items))
    )
      return { personId: person.id, positionId: target, items: [...now.items] }
    const old = before.find((own) => own.personId === person.id && own.positionId === target)
    return old ? { ...old, items: this.named(old.items, uses) } : null
  }

  private named(items: readonly MergeItem[], uses: PositionUses): AccessItem[] {
    const known = [...uses.access.values(), ...[...uses.own.values()].map((own) => own.items)].flat()
    const names = new Map(known.map((item) => [item.systemId, item.name]))
    return items.map((item) => ({ ...item, name: names.get(item.systemId) ?? item.systemId }))
  }

  private accessAfterUndo(people: readonly { now: readonly AccessItem[]; after: readonly AccessItem[] }[]) {
    const outcomes = people.map(({ now, after }) => packageOutcome([{ people: 1, items: now }], after))
    return {
      gains: linesOf(outcomes.flatMap((outcome) => outcome.gains)),
      losses: linesOf(outcomes.flatMap((outcome) => outcome.losses)),
    }
  }

  private tracksAfterUndo(
    targets: readonly string[],
    positionId: string,
    restored: readonly { trackId: string; positionIds: readonly string[] }[],
    uses: PositionUses,
  ) {
    const titles = new Map<string, TrackItem>(
      [...uses.tracks.values()].flat().map((track) => [track.id, track]),
    )
    const now = new Set((uses.tracks.get(positionId) ?? []).map((track) => track.id))
    const after = (target: string) =>
      new Set(
        [...titles.keys()].filter((id) => {
          const changed = restored.find((track) => track.trackId === id)
          return changed
            ? changed.positionIds.includes(target)
            : (uses.tracks.get(target) ?? []).some((track) => track.id === id)
        }),
      )
    const named = (ids: readonly string[]) => ({
      people: 1,
      names: ids.map((id) => titles.get(id)?.title ?? id),
    })
    const next = targets.map(after)
    return {
      gains: linesOf(next.map((ids) => named([...ids].filter((id) => !now.has(id))))),
      losses: linesOf(next.map((ids) => named([...now].filter((id) => !ids.has(id))))),
    }
  }

  private async announceHolders(positionIds: readonly string[]): Promise<void> {
    const people = await this.deps.core.listPeople()
    await this.deps.core.announce(
      people
        .filter((person) => works(person) && person.positionId && positionIds.includes(person.positionId))
        .map((person) => person.id),
    )
  }
}
