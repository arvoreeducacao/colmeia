import { z } from 'zod'
import { type Person, type Position, personStatusSchema, type Team } from '../core/types.js'

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const chartPersonSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  preferredName: z.string().nullable(),
  positionTitle: z.string().nullable(),
  teamId: z.uuid().nullable(),
  status: personStatusSchema,
  startDate: calendarDate.nullable(),
  arriving: z.boolean(),
})
export type ChartPerson = z.infer<typeof chartPersonSchema>

export type ChartArea = {
  id: string
  name: string
  lead: ChartPerson | null
  headcount: number
  arriving: ChartPerson[]
  areas: ChartArea[]
}

export const chartAreaSchema: z.ZodType<ChartArea> = z.lazy(() =>
  z.object({
    id: z.uuid(),
    name: z.string(),
    lead: chartPersonSchema.nullable(),
    headcount: z.number().int().nonnegative(),
    arriving: z.array(chartPersonSchema),
    areas: z.array(chartAreaSchema),
  }),
)

export const orgChartSchema = z.object({
  top: chartPersonSchema.nullable(),
  areas: z.array(chartAreaSchema),
  headcount: z.number().int().nonnegative(),
  arriving: z.number().int().nonnegative(),
  people: z.array(chartPersonSchema),
})
export type OrgChart = z.infer<typeof orgChartSchema>

export type OrgChartInput = { people: Person[]; teams: Team[]; positions: Position[]; today: string }

export function isArriving(person: Pick<Person, 'status' | 'startDate'>, today: string): boolean {
  if (person.status === 'candidate_hired') return true
  return person.status === 'onboarding' && person.startDate !== null && person.startDate > today
}

export function isPresent(person: Pick<Person, 'status' | 'startDate'>, today: string): boolean {
  return person.status !== 'offboarded' && !isArriving(person, today)
}

const byName = new Intl.Collator('pt-BR', { sensitivity: 'base' })

export function buildOrgChart({ people, teams, positions, today }: OrgChartInput): OrgChart {
  const titles = new Map(positions.map((position) => [position.id, position.title]))
  const teamIds = new Set(teams.map((team) => team.id))
  const toChartPerson = (person: Person): ChartPerson => ({
    id: person.id,
    name: person.name,
    preferredName: person.preferredName,
    positionTitle: person.positionId ? (titles.get(person.positionId) ?? null) : null,
    teamId: person.teamId,
    status: person.status,
    startDate: person.startDate,
    arriving: isArriving(person, today),
  })
  const present = people.filter((person) => isPresent(person, today))
  const arriving = people.filter((person) => isArriving(person, today))
  const presentById = new Map(present.map((person) => [person.id, person]))

  const childrenOf = new Map<string | null, Team[]>()
  for (const team of teams) {
    const parent = team.parentId && teamIds.has(team.parentId) ? team.parentId : null
    childrenOf.set(parent, [...(childrenOf.get(parent) ?? []), team])
  }
  for (const list of childrenOf.values()) list.sort((a, b) => byName.compare(a.name, b.name))

  const subtree = (teamId: string): Set<string> => {
    const ids = new Set<string>([teamId])
    const stack = [teamId]
    while (stack.length > 0) {
      const current = stack.pop() as string
      for (const child of childrenOf.get(current) ?? []) {
        if (!ids.has(child.id)) {
          ids.add(child.id)
          stack.push(child.id)
        }
      }
    }
    return ids
  }

  const toArea = (team: Team): ChartArea => {
    const ids = subtree(team.id)
    const lead = team.leadId ? presentById.get(team.leadId) : undefined
    return {
      id: team.id,
      name: team.name,
      lead: lead ? toChartPerson(lead) : null,
      headcount: present.filter((person) => person.teamId !== null && ids.has(person.teamId)).length,
      arriving: arriving
        .filter((person) => person.teamId !== null && ids.has(person.teamId))
        .sort((a, b) => (a.startDate ?? '').localeCompare(b.startDate ?? ''))
        .map(toChartPerson),
      areas: (childrenOf.get(team.id) ?? []).map(toArea),
    }
  }

  const roots = childrenOf.get(null) ?? []
  const companyTeam =
    roots.length === 1 && (childrenOf.get(roots[0]?.id ?? '') ?? []).length > 0 ? roots[0] : null
  const unledPeople = present.filter((person) => person.leaderId === null)
  const topPerson = companyTeam?.leadId
    ? presentById.get(companyTeam.leadId)
    : unledPeople.length === 1
      ? unledPeople[0]
      : undefined
  const areas = companyTeam ? (childrenOf.get(companyTeam.id) ?? []).map(toArea) : roots.map(toArea)

  return {
    top: topPerson ? toChartPerson(topPerson) : null,
    areas,
    headcount: present.length,
    arriving: arriving.length,
    people: [...present, ...arriving].sort((a, b) => byName.compare(a.name, b.name)).map(toChartPerson),
  }
}
