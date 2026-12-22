import type { PositionCatalog } from '../core/catalog.js'
import { isSelectable, positionLabel } from '../core/positions.js'
import type { CoreStore } from '../core/store.js'
import type { Person } from '../core/types.js'
import {
  accessOf,
  effectsKey,
  effectsOfMove,
  hasEffects,
  type OwnItems,
  type PositionUses,
} from './effects.js'
import type {
  AccessItem,
  Catalog,
  CatalogOptions,
  CorrectionInput,
  Effects,
  Placement,
  TrackItem,
} from './model.js'

export type PositionsDeps = {
  core: Pick<CoreStore, 'getPerson' | 'listPeople' | 'listPositions' | 'listSeniorities' | 'upsertPerson'>
  catalog: PositionCatalog
  access: {
    positionItems(): Promise<ReadonlyMap<string, readonly AccessItem[]>>
    ownItems(): Promise<ReadonlyMap<string, OwnItems>>
  }
  learning: { positionTracks(): Promise<ReadonlyMap<string, readonly TrackItem[]>> }
}

export class PositionsError extends Error {
  constructor(readonly code: 'unknown_person' | 'unknown_position' | 'unknown_seniority') {
    super(code)
    this.name = 'PositionsError'
  }
}

export class NeedsReview extends Error {
  constructor(
    readonly key: string,
    readonly effects: Effects,
  ) {
    super('needs_review')
    this.name = 'NeedsReview'
  }
}

const works = (person: Person) => person.status !== 'offboarded'

function countBy(people: readonly Person[], idOf: (person: Person) => string | null | undefined) {
  const counts = new Map<string, number>()
  for (const person of people) {
    const id = idOf(person)
    if (id && works(person)) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return counts
}

export class PositionsService {
  constructor(private readonly deps: PositionsDeps) {}

  async list(): Promise<Catalog> {
    const { core } = this.deps
    const [people, positions, seniorities, uses] = await Promise.all([
      core.listPeople(),
      core.listPositions(),
      core.listSeniorities(),
      this.uses(),
    ])
    const holders = countBy(people, (person) => person.positionId)
    const own = countBy(people, (person) => person.seniorityId)
    return {
      positions: positions
        .filter((position) => !position.mergedInto)
        .map((position) => ({
          id: position.id,
          title: position.title,
          level: position.level,
          people: holders.get(position.id) ?? 0,
          systems: uses.access.get(position.id)?.length ?? 0,
          tracks: uses.tracks.get(position.id)?.length ?? 0,
          archived: position.archived === true,
        })),
      seniorities: seniorities.map(({ id, name, archived }) => ({
        id,
        name,
        archived,
        people: own.get(id) ?? 0,
      })),
    }
  }

  async options(): Promise<CatalogOptions> {
    const { core } = this.deps
    const [positions, seniorities] = await Promise.all([core.listPositions(), core.listSeniorities()])
    return {
      positions: positions
        .filter((position) => !position.mergedInto)
        .map((position) => ({
          id: position.id,
          title: positionLabel(position),
          archived: !isSelectable(position),
        })),
      seniorities: seniorities.map(({ id, name, archived }) => ({ id, name, archived })),
    }
  }

  async placement(personId: string): Promise<Placement> {
    const person = await this.requirePerson(personId)
    return { positionId: person.positionId, seniorityId: person.seniorityId ?? null }
  }

  async correct(personId: string, input: CorrectionInput, by: string): Promise<void> {
    const { core, catalog } = this.deps
    const person = await this.requirePerson(personId)
    const from = { positionId: person.positionId, seniorityId: person.seniorityId ?? null }
    const to = { positionId: input.positionId, seniorityId: input.seniorityId }
    if (from.positionId === to.positionId && from.seniorityId === to.seniorityId) return
    if (to.positionId && to.positionId !== from.positionId) {
      const position = (await core.listPositions()).find((item) => item.id === to.positionId)
      if (!position || !isSelectable(position)) throw new PositionsError('unknown_position')
    }
    if (to.seniorityId && to.seniorityId !== from.seniorityId) {
      const seniority = (await core.listSeniorities()).find((item) => item.id === to.seniorityId)
      if (!seniority || seniority.archived) throw new PositionsError('unknown_seniority')
    }
    if (works(person) && from.positionId !== to.positionId) {
      const uses = await this.uses()
      const effects = effectsOfMove(uses, from.positionId, to.positionId, accessOf(uses, person))
      const key = effectsKey(effects)
      if (hasEffects(effects) && input.accepted !== key) throw new NeedsReview(key, effects)
    }
    await core.upsertPerson({ ...person, ...to })
    await catalog.recordCorrection({ personId, from, to, by })
  }

  async uses(): Promise<PositionUses> {
    const [access, own, tracks] = await Promise.all([
      this.deps.access.positionItems(),
      this.deps.access.ownItems(),
      this.deps.learning.positionTracks(),
    ])
    return { access, own, tracks }
  }

  private async requirePerson(personId: string): Promise<Person> {
    const person = await this.deps.core.getPerson(personId)
    if (!person) throw new PositionsError('unknown_person')
    return person
  }
}
