export const MIN_GROUP_SIZE = 5

export const COMPANY_GROUP = 'company'

export type GroupTeam = { id: string; parentId: string | null }

export type GroupCount = { key: string; teamId: string | null; count: number }

function teamChildren(teams: readonly GroupTeam[]): Map<string, string[]> {
  const known = new Set(teams.map((team) => team.id))
  const children = new Map<string, string[]>([[COMPANY_GROUP, []]])
  for (const team of teams) children.set(team.id, [])
  for (const team of teams) {
    const parent = team.parentId && known.has(team.parentId) ? team.parentId : COMPANY_GROUP
    children.get(parent)?.push(team.id)
  }
  return children
}

export function groupCounts(
  teams: readonly GroupTeam[],
  members: ReadonlyMap<string | null, number>,
): GroupCount[] {
  const known = new Set(teams.map((team) => team.id))
  const children = teamChildren(teams)
  const totals = new Map<string, number>()
  const visit = (key: string, seen: Set<string>): number => {
    if (seen.has(key)) return 0
    seen.add(key)
    const own =
      key === COMPANY_GROUP
        ? [...members].reduce((sum, [teamId, count]) => sum + (teamId && known.has(teamId) ? 0 : count), 0)
        : (members.get(key) ?? 0)
    const total = own + (children.get(key) ?? []).reduce((sum, child) => sum + visit(child, seen), 0)
    totals.set(key, total)
    return total
  }
  visit(COMPANY_GROUP, new Set())
  return [...totals].map(([key, count]) => ({
    key,
    teamId: key === COMPANY_GROUP ? null : key,
    count,
  }))
}

export function shownGroups(
  teams: readonly GroupTeam[],
  members: ReadonlyMap<string | null, number>,
  minimum = MIN_GROUP_SIZE,
): Set<string> {
  const children = teamChildren(teams)
  const counts = new Map(groupCounts(teams, members).map((group) => [group.key, group.count]))
  const shown = new Set([...counts].filter(([, count]) => count >= minimum).map(([key]) => key))
  const topShown = (key: string): string[] =>
    (children.get(key) ?? []).flatMap((child) => (shown.has(child) ? [child] : topShown(child)))
  let changed = true
  while (changed) {
    changed = false
    for (const key of [...shown]) {
      const below = topShown(key)
      const rest = (counts.get(key) ?? 0) - below.reduce((sum, child) => sum + (counts.get(child) ?? 0), 0)
      if (rest === 0 || rest >= minimum || below.length === 0) continue
      const smallest = below.reduce((a, b) => ((counts.get(a) ?? 0) <= (counts.get(b) ?? 0) ? a : b))
      shown.delete(smallest)
      changed = true
    }
  }
  return shown
}
