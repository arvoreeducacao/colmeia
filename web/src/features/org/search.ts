import type { ChartArea, ChartPerson } from '../../../../src/org/chart.js'

export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim()
}

export function personMatches(person: ChartPerson, query: string): boolean {
  const wanted = normalize(query)
  if (!wanted) return false
  return [person.name, person.preferredName ?? '', person.positionTitle ?? ''].some((field) =>
    normalize(field).includes(wanted),
  )
}

export function areaMatches(area: ChartArea, query: string): boolean {
  const wanted = normalize(query)
  if (!wanted) return false
  return normalize(area.name).includes(wanted) || (area.lead ? personMatches(area.lead, query) : false)
}

export function countMatches(
  areas: readonly ChartArea[],
  people: readonly ChartPerson[],
  query: string,
): number {
  if (!normalize(query)) return 0
  const countAreas = (list: readonly ChartArea[]): number =>
    list.reduce(
      (total, area) =>
        total + (normalize(area.name).includes(normalize(query)) ? 1 : 0) + countAreas(area.areas),
      0,
    )
  return countAreas(areas) + people.filter((person) => personMatches(person, query)).length
}

export function shortName(person: Pick<ChartPerson, 'name' | 'preferredName'>): string {
  return person.preferredName ?? person.name.split(/\s+/)[0] ?? person.name
}
