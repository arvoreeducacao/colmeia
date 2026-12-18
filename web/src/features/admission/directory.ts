import { z } from 'zod'
import { type ChartArea, orgChartSchema } from '../../../../src/org/chart.js'
import { fetchJsonOr } from '../../api/fetch-json.js'

export type Directory = {
  people: { id: string; name: string; teamId?: string | null }[]
  teams: { id: string; name: string }[]
  positions: { id: string; title: string }[]
}

const positionsSchema = z.object({ positions: z.array(z.object({ id: z.string(), title: z.string() })) })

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
  }
}

export async function loadDirectory(signal: AbortSignal): Promise<Directory> {
  if (import.meta.env.DEV) {
    const live = await Promise.all([
      fetchJsonOr('/api/org/chart', orgChartSchema, { signal }),
      fetchJsonOr('/api/access/board', positionsSchema, { signal }),
    ]).catch(() => null)
    if (!live) return exampleDirectory()
    return toDirectory(...live)
  }
  const [chart, board] = await Promise.all([
    fetchJsonOr('/api/org/chart', orgChartSchema, { signal }),
    fetchJsonOr('/api/access/board', positionsSchema, { signal }).catch(() => ({ positions: [] })),
  ])
  return toDirectory(chart, board)
}

function toDirectory(
  chart: z.infer<typeof orgChartSchema>,
  board: z.infer<typeof positionsSchema>,
): Directory {
  return {
    people: chart.people.map((person) => ({ id: person.id, name: person.name, teamId: person.teamId })),
    teams: flatten(chart.areas),
    positions: board.positions,
  }
}

export const nameOf = (list: readonly { id: string; name: string }[], id: string | null) =>
  id ? (list.find((item) => item.id === id)?.name ?? null) : null

export const titleOf = (directory: Directory, id: string | null) =>
  id ? (directory.positions.find((position) => position.id === id)?.title ?? null) : null
