import type { z } from 'zod'
import { type ChartArea, orgChartSchema } from '../../../../src/org/chart.js'
import { type CatalogOptions, catalogOptionsSchema } from '../../../../src/positions/model.js'
import { fetchJsonOr } from '../../api/fetch-json.js'

export type Directory = {
  people: { id: string; name: string; teamId?: string | null }[]
  teams: { id: string; name: string }[]
  positions: { id: string; title: string; archived?: boolean }[]
  seniorities: { id: string; name: string; archived?: boolean }[]
}

const optionsPath = '/api/positions/options'

function flatten(areas: readonly ChartArea[]): { id: string; name: string }[] {
  return areas.flatMap((area) => [{ id: area.id, name: area.name }, ...flatten(area.areas)])
}

async function exampleDirectory(): Promise<Directory> {
  const { exampleOrg } = await import('../../../../src/org/fixtures.js')
  return {
    people: exampleOrg.people.map((person) => ({ id: person.id, name: person.name, teamId: person.teamId })),
    teams: exampleOrg.teams.map((team) => ({ id: team.id, name: team.name })),
    positions: exampleOrg.positions.map((position) => ({
      id: position.id,
      title: [position.title, position.level].filter(Boolean).join(' '),
    })),
    seniorities: (await import('../positions/example.js')).exampleOptions().seniorities,
  }
}

export async function loadDirectory(signal: AbortSignal): Promise<Directory> {
  if (import.meta.env.DEV) {
    const live = await Promise.all([
      fetchJsonOr('/api/org/chart', orgChartSchema, { signal }),
      fetchJsonOr(optionsPath, catalogOptionsSchema, { signal }),
    ]).catch(() => null)
    if (!live) return exampleDirectory()
    return toDirectory(...live)
  }
  const [chart, options] = await Promise.all([
    fetchJsonOr('/api/org/chart', orgChartSchema, { signal }),
    fetchJsonOr(optionsPath, catalogOptionsSchema, { signal }).catch(
      (): CatalogOptions => ({ positions: [], seniorities: [] }),
    ),
  ])
  return toDirectory(chart, options)
}

function toDirectory(chart: z.infer<typeof orgChartSchema>, options: CatalogOptions): Directory {
  return {
    people: chart.people.map((person) => ({ id: person.id, name: person.name, teamId: person.teamId })),
    teams: flatten(chart.areas),
    positions: options.positions,
    seniorities: options.seniorities,
  }
}

export const nameOf = (list: readonly { id: string; name: string }[], id: string | null) =>
  id ? (list.find((item) => item.id === id)?.name ?? null) : null

export const titleOf = (directory: Directory, id: string | null) =>
  id ? (directory.positions.find((position) => position.id === id)?.title ?? null) : null
