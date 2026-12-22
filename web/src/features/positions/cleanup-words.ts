import { interpolate, normalize, plural } from '../../i18n/format.js'
import type { CleanupGroup, MergeInput } from './api.js'
import { MergeChanged } from './api.js'
import { memberLabel } from './merge-words.js'
import { positionsMessages } from './messages.js'
import { nameProblem } from './name-form.js'
import { pickProblem, settleOnce, type settlePick } from './pick-fields.js'

const t = positionsMessages.cleanup

export type SeniorityDrafts = Record<string, string | null>

type Member = CleanupGroup['members'][number]

export const seniorityFor = (member: Member, drafts: SeniorityDrafts): string | null =>
  member.id in drafts ? (drafts[member.id] ?? null) : member.seniorityId

export function mixedNames(groups: readonly CleanupGroup[]) {
  const marked = groups.flatMap((group) => group.members.filter((member) => member.marked))
  const shown = marked.slice(0, 2)
  const count = groups.reduce((sum, group) => sum + group.members.length, 0)
  return {
    count,
    names: shown.map(memberLabel).join('; '),
    more: count - shown.length,
  }
}

export function cleanupSummary(groups: readonly CleanupGroup[], drafts: SeniorityDrafts): string {
  const members = groups.flatMap((group) => group.members)
  const receiving = members.reduce(
    (sum, member) => sum + (seniorityFor(member, drafts) ? member.receiving : 0),
    0,
  )
  return [
    members.length > groups.length
      ? interpolate(plural(groups.length, t.become), { from: members.length })
      : null,
    plural(receiving, t.receive),
  ]
    .filter(Boolean)
    .join(' ')
}

export function searchGroups(groups: readonly CleanupGroup[], query: string): CleanupGroup[] {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  return groups.filter((group) => {
    const text = normalize([group.title, ...group.members.map(memberLabel)].join(' '))
    return words.every((word) => text.includes(word))
  })
}

export const chooseLink = (group: CleanupGroup) =>
  `/settings/positions/merge?${new URLSearchParams([
    ...group.members.map((member) => ['id', member.id]),
    ['title', group.title],
    ['keep', group.positionId],
  ])}`

function problemOf(error: unknown): string {
  if (error instanceof MergeChanged) return t.changed
  return nameProblem(error) ?? pickProblem(error, t.failed)
}

export async function applyCleanup(
  groups: readonly CleanupGroup[],
  drafts: SeniorityDrafts,
  save: (input: MergeInput) => Promise<unknown>,
  onStep: (step: number) => void,
  settle?: typeof settlePick,
): Promise<Record<string, string>> {
  const settled = settleOnce(settle)
  const problems: Record<string, string> = {}
  for (const [index, group] of groups.entries()) {
    onStep(index + 1)
    if (group.members.every((member) => seniorityFor(member, drafts) === null)) {
      problems[group.positionId] = t.needsOne
      continue
    }
    try {
      const members: MergeInput['members'] = []
      for (const member of group.members)
        members.push({
          positionId: member.id,
          seniorityId: await settled('seniority', seniorityFor(member, drafts)),
        })
      await save({
        key: group.key,
        positionId: group.positionId,
        title: group.title,
        members,
        packageFrom: null,
        tracks: [],
      })
    } catch (error) {
      problems[group.positionId] = problemOf(error)
    }
  }
  return problems
}
