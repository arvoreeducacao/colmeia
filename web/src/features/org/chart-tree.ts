import type { ChartArea, ChartPerson, OrgChart } from '../../../../src/org/chart.js'
import { plural } from '../../i18n/format.js'
import { messages } from './messages.js'
import { areaMatches, normalize, personMatches } from './search.js'

const text = messages.orgChart.tree

function leadIds(area: ChartArea): Set<string> {
  const ids = new Set<string>()
  if (area.lead) ids.add(area.lead.id)
  for (const child of area.areas) if (child.lead) ids.add(child.lead.id)
  return ids
}

export function directMembers(
  area: ChartArea,
  people: readonly ChartPerson[],
  top: ChartPerson | null,
): ChartPerson[] {
  const leads = leadIds(area)
  const members = people.filter(
    (person) => person.teamId === area.id && !leads.has(person.id) && person.id !== top?.id,
  )
  return [...members.filter((person) => !person.arriving), ...members.filter((person) => person.arriving)]
}

export function branchContents(areas: number, members: number): string {
  const parts: string[] = []
  if (areas > 0) parts.push(plural(areas, text.areas))
  if (members > 0) parts.push(plural(members, text.members))
  return parts.join(' · ')
}

export function topAreaIds(chart: Pick<OrgChart, 'areas'>): Set<string> {
  return new Set(chart.areas.map((area) => area.id))
}

export function allAreaIds(chart: Pick<OrgChart, 'areas'>): Set<string> {
  const ids = new Set<string>()
  const visit = (areas: readonly ChartArea[]) => {
    for (const area of areas) {
      ids.add(area.id)
      visit(area.areas)
    }
  }
  visit(chart.areas)
  return ids
}

export function areasToReveal(chart: Pick<OrgChart, 'areas' | 'people' | 'top'>, query: string): Set<string> {
  const open = new Set<string>()
  if (!normalize(query)) return open
  const visit = (area: ChartArea): boolean => {
    let reveals = directMembers(area, chart.people, chart.top).some((person) => personMatches(person, query))
    for (const child of area.areas) {
      const inside = visit(child)
      if (inside || areaMatches(child, query)) reveals = true
    }
    if (reveals) open.add(area.id)
    return reveals
  }
  for (const area of chart.areas) visit(area)
  return open
}
