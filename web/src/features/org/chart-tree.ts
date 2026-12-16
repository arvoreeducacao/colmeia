import type { ChartArea, ChartPerson, OrgChart } from '../../../../src/org/chart.js'
import { plural } from '../../i18n/format.js'
import { messages } from './messages.js'
import { areaMatches, normalize, personMatches } from './search.js'

const text = messages.orgChart.tree

export const chartMinZoom = 0.4
export const chartMaxZoom = 1.5
export const chartFirstZoomFloor = 0.75
const chartZoomSteps = [0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.5] as const
const wheelSensitivity = 0.002
const epsilon = 0.001

export function clampChartZoom(zoom: number): number {
  return Math.round(Math.min(chartMaxZoom, Math.max(chartMinZoom, zoom)) * 100) / 100
}

export function stepChartZoom(zoom: number, direction: 1 | -1): number {
  const next =
    direction > 0
      ? chartZoomSteps.find((step) => step > zoom + epsilon)
      : [...chartZoomSteps].reverse().find((step) => step < zoom - epsilon)
  return next ?? (direction > 0 ? chartMaxZoom : chartMinZoom)
}

export function wheelChartZoom(zoom: number, deltaY: number): number {
  return clampChartZoom(zoom * Math.exp(-deltaY * wheelSensitivity))
}

export function fitChartZoom(contentWidth: number, availableWidth: number): number {
  if (contentWidth <= 0 || availableWidth <= 0) return 1
  return clampChartZoom(Math.min(1, availableWidth / contentWidth))
}

export function firstChartZoom(contentWidth: number, availableWidth: number): number {
  return Math.max(chartFirstZoomFloor, fitChartZoom(contentWidth, availableWidth))
}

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
