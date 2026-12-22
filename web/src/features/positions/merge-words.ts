import { interpolate, normalize, plural } from '../../i18n/format.js'
import type { MergeMember, MergePreview, Outcome } from './api.js'
import { everyPackage, sameAccess } from './api.js'
import { positionsMessages } from './messages.js'

const t = positionsMessages.merge

const list = new Intl.ListFormat('pt-BR', { type: 'conjunction' })

export const joinNames = (names: readonly string[]) => list.format(names)

export const memberLabel = ({ title, level }: { title: string; level: string | null }) =>
  level ? interpolate(t.level, { title, level }) : title

export function outcomeText({ gains, losses }: Outcome): string {
  const lines = (outcome: Outcome['gains'], forms: typeof t.gains | typeof t.losses, none: string) =>
    outcome.length === 0
      ? [none]
      : outcome.map((line) => interpolate(plural(line.people, forms), { names: joinNames(line.names) }))
  return [...lines(gains, t.gains, t.noGains), ...lines(losses, t.losses, t.noLosses)].join(' ')
}

export const newcomersText = (systems: readonly string[] = []) =>
  systems.length > 0 ? interpolate(t.newcomers, { names: joinNames(systems) }) : t.newcomersNone

export type MergeDraft = {
  positionId: string
  title: string
  seniorities: Record<string, string | null>
  packageFrom: string | null
  tracks: Record<string, boolean | undefined>
}

export function firstDraft(
  preview: MergePreview,
  given: { title?: string | null; keep?: string | null } = {},
): MergeDraft {
  const open = preview.members.filter((member) => !member.archived)
  const most = [...open].sort((a, b) => b.people.length - a.people.length)[0]
  const kept = open.find((member) => member.id === given.keep) ?? most ?? preview.members[0]
  return {
    positionId: kept?.id ?? '',
    title: given.title ?? kept?.title ?? '',
    seniorities: Object.fromEntries(preview.members.map((member) => [member.id, member.seniorityId])),
    packageFrom: null,
    tracks: {},
  }
}

export type Change = { id: string; name: string; from: string; to: string }

const placeText = (title: string, seniority: string | null) => [title, seniority].filter(Boolean).join(', ')

export function changesFor(
  members: readonly MergeMember[],
  draft: MergeDraft,
  seniorityName: (value: string | null) => string | null,
): Change[] {
  const separated = members.some((member) => draft.seniorities[member.id])
  const levels = new Set(members.map((member) => normalize(member.level ?? '')))
  const keptLevel = separated || levels.size > 1 ? null : (members[0]?.level ?? null)
  return members
    .flatMap((member) =>
      member.people.map((person) => ({
        id: person.id,
        name: person.name,
        from: placeText(member.title, person.seniority ?? member.level),
        to: placeText(
          draft.title.trim(),
          person.seniority ?? seniorityName(draft.seniorities[member.id] ?? null) ?? keptLevel,
        ),
      })),
    )
    .filter((change) => change.from !== change.to)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
}

export const packageName = (from: string, members: readonly MergeMember[]) => {
  if (from === sameAccess) return t.packageSame
  if (from === everyPackage) return t.packageAll
  const member = members.find((item) => item.id === from)
  return interpolate(t.packageOf, { name: member ? memberLabel(member) : '' })
}
