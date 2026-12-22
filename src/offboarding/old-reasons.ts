import type { CoreStore } from '../core/store.js'
import type { Viewer } from '../core/types.js'
import { FlowError } from '../flows/engine.js'
import { knownReasons } from './numbers-model.js'
import { formerSide, type MergePair, type OldReasons, suggestReason } from './old-reasons-model.js'
import { type ExitReasons, oldReasonKey } from './reasons.js'
import type { DecidedBy } from './register-model.js'

const PURPOSE = 'old_exit_reasons'

export class OldReasonsDesk {
  constructor(
    private readonly deps: {
      core: Pick<CoreStore, 'listPeople' | 'readFieldOfMany' | 'getPerson'>
      reasons: ExitReasons
    },
  ) {}

  async page(viewer: Viewer): Promise<OldReasons> {
    this.require(viewer)
    const { reasons } = this.deps
    const [old, names, list, merges] = await Promise.all([
      this.oldNames(viewer),
      reasons.names(),
      reasons.list(),
      reasons.merges(),
    ])
    const known = knownReasons(names)
    const options = list.filter((reason) => !reason.archived)
    const mergeOf = new Map(merges.map((merge) => [merge.key, merge]))
    const editors = new Map(
      await Promise.all(
        [...new Set(merges.flatMap((merge) => (merge.by ? [merge.by] : [])))].map(async (id) => {
          const person = await this.deps.core.getPerson(id)
          return [id, person?.preferredName ?? person?.name ?? null] as const
        }),
      ),
    )
    const unknown = old.filter(({ decidedBy, name }) => known(decidedBy, name) === undefined)
    return {
      options,
      pending: unknown
        .filter(({ key }) => !mergeOf.has(key))
        .map((item) => {
          const target = suggestReason(item.decidedBy, item.name, names)
          const option = options.find(
            (reason) => reason.decidedBy === item.decidedBy && reason.name === target,
          )
          return { ...item, suggestedId: option?.id ?? null }
        })
        .sort((a, b) => Number(a.suggestedId === null) - Number(b.suggestedId === null)),
      merged: unknown.flatMap((item) => {
        const merge = mergeOf.get(item.key)
        if (!merge) return []
        const byName = merge.by ? (editors.get(merge.by) ?? null) : null
        return [{ ...item, reasonName: merge.reasonName, byName, at: merge.at.toISOString() }]
      }),
    }
  }

  async merge(viewer: Viewer, pairs: readonly MergePair[]): Promise<OldReasons> {
    const { pending, options } = await this.page(viewer)
    const fits = pairs.every(({ key, reasonId }) => {
      const item = pending.find((old) => old.key === key)
      return item && options.some((reason) => reason.id === reasonId && reason.decidedBy === item.decidedBy)
    })
    if (!fits) throw new FlowError('invalid_input', 'the old reason or the new one is not in the list')
    await this.deps.reasons.merge(pairs, viewer.personId)
    return this.page(viewer)
  }

  async undo(viewer: Viewer, key: string): Promise<OldReasons> {
    this.require(viewer)
    await this.deps.reasons.unmerge(key)
    return this.page(viewer)
  }

  private require(viewer: Viewer): void {
    if (!viewer.roles.includes('people_team'))
      throw new FlowError('forbidden', 'only the people team merges old exit reasons')
  }

  private async oldNames(viewer: Viewer): Promise<{ key: string; decidedBy: DecidedBy; name: string }[]> {
    const { core } = this.deps
    const ids = (await core.listPeople()).filter((person) => person.endDate).map((person) => person.id)
    const [types, kept] = await Promise.all([
      core.readFieldOfMany(viewer, ids, 'exit_type', PURPOSE),
      core.readFieldOfMany(viewer, ids, 'exit_reason', PURPOSE),
    ])
    const found = new Map<string, { key: string; decidedBy: DecidedBy; name: string }>()
    for (const [personId, reason] of kept) {
      const name = reason?.trim()
      if (!name) continue
      const decidedBy = formerSide(types.get(personId) ?? null)
      const key = oldReasonKey(decidedBy, name)
      if (!found.has(key)) found.set(key, { key, decidedBy, name })
    }
    return [...found.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  }
}
