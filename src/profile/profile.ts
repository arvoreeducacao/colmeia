import { z } from 'zod'
import { isLeaderOf } from '../core/org.js'
import { canRead } from '../core/policy.js'
import {
  type Person,
  type Position,
  personStatusSchema,
  type Team,
  tierSchema,
  timelineEventSchema,
  type Viewer,
} from '../core/types.js'
import { isArriving } from '../org/chart.js'
import { profileFieldNames, profileFields, profilePurpose } from './fields.js'
import { type ProfileSource, reportingLines } from './source.js'

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const collator = new Intl.Collator('pt-BR')

export const personRefSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  positionTitle: z.string().nullable(),
})
export type PersonRef = z.infer<typeof personRefSchema>

export const peopleGroups = ['active', 'on_leave', 'left', 'arriving'] as const
export const peopleGroupSchema = z.enum(peopleGroups)
export type PeopleGroup = z.infer<typeof peopleGroupSchema>

export const peopleRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  preferredName: z.string().nullable(),
  positionTitle: z.string().nullable(),
  level: z.string().nullable(),
  teamName: z.string().nullable(),
  leader: personRefSchema.nullable(),
  status: personStatusSchema,
  startDate: calendarDate.nullable(),
  endDate: calendarDate.nullable(),
  group: peopleGroupSchema,
})
export type PeopleRow = z.infer<typeof peopleRowSchema>

export const peopleListSchema = z.object({
  rows: z.array(peopleRowSchema),
  counts: z.object({
    active: z.number().int().nonnegative(),
    on_leave: z.number().int().nonnegative(),
    left: z.number().int().nonnegative(),
    arriving: z.number().int().nonnegative(),
  }),
})
export type PeopleList = z.infer<typeof peopleListSchema>

export const profileRelations = ['self', 'leader', 'other'] as const

export const profileSchema = z.object({
  person: z.object({
    id: z.uuid(),
    name: z.string(),
    preferredName: z.string().nullable(),
    workEmail: z.email(),
    status: personStatusSchema,
    startDate: calendarDate.nullable(),
    endDate: calendarDate.nullable(),
    positionTitle: z.string().nullable(),
    level: z.string().nullable(),
    teamName: z.string().nullable(),
    arriving: z.boolean(),
  }),
  leader: personRefSchema.nullable(),
  chain: z.array(personRefSchema),
  reports: z.array(personRefSchema),
  teamSize: z.number().int().nonnegative(),
  relation: z.enum(profileRelations),
  fields: z.array(
    z.object({ field: z.enum(profileFieldNames), tier: tierSchema, value: z.string().nullable() }),
  ),
  events: z.array(timelineEventSchema),
})
export type Profile = z.infer<typeof profileSchema>

type Directory = {
  people: Map<string, Person>
  teams: Map<string, Team>
  positions: Map<string, Position>
}

function directory(
  people: readonly Person[],
  teams: readonly Team[],
  positions: readonly Position[],
): Directory {
  return {
    people: new Map(people.map((person) => [person.id, person])),
    teams: new Map(teams.map((team) => [team.id, team])),
    positions: new Map(positions.map((position) => [position.id, position])),
  }
}

function personRef(person: Person, dir: Directory): PersonRef {
  return {
    id: person.id,
    name: person.name,
    positionTitle: person.positionId ? (dir.positions.get(person.positionId)?.title ?? null) : null,
  }
}

function leaderRef(person: Person, dir: Directory): PersonRef | null {
  const leader = person.leaderId ? dir.people.get(person.leaderId) : undefined
  return leader ? personRef(leader, dir) : null
}

function yearBefore(today: string): string {
  const [year, month, day] = today.split('-')
  return `${Number(year) - 1}-${month}-${day}`
}

export function peopleGroup(person: Person, today: string): PeopleGroup | null {
  if (person.status === 'offboarded') {
    return person.endDate && person.endDate >= yearBefore(today) ? 'left' : null
  }
  if (isArriving(person, today)) return 'arriving'
  if (person.status === 'on_leave') return 'on_leave'
  return 'active'
}

export function buildPeopleList(input: {
  people: Person[]
  teams: Team[]
  positions: Position[]
  today: string
}): PeopleList {
  const dir = directory(input.people, input.teams, input.positions)
  const counts = { active: 0, on_leave: 0, left: 0, arriving: 0 }
  const rows: PeopleRow[] = []
  for (const person of input.people) {
    const group = peopleGroup(person, input.today)
    if (!group) continue
    counts[group] += 1
    const position = person.positionId ? dir.positions.get(person.positionId) : undefined
    rows.push({
      id: person.id,
      name: person.name,
      preferredName: person.preferredName,
      positionTitle: position?.title ?? null,
      level: position?.level ?? null,
      teamName: person.teamId ? (dir.teams.get(person.teamId)?.name ?? null) : null,
      leader: leaderRef(person, dir),
      status: person.status,
      startDate: person.startDate,
      endDate: person.endDate,
      group,
    })
  }
  rows.sort((a, b) => collator.compare(a.name, b.name))
  return { rows, counts }
}

export async function loadProfile(input: {
  source: ProfileSource
  viewer: Viewer
  personId: string
  today: string
}): Promise<Profile | undefined> {
  const { source, viewer, personId, today } = input
  const person = await source.getPerson(personId)
  if (!person) return undefined
  const [people, teams, positions, events] = await Promise.all([
    source.listPeople(),
    source.listTeams(),
    source.listPositions(),
    source.listEvents(viewer, personId),
  ])
  const dir = directory(people, teams, positions)
  const lines = reportingLines(people)
  const position = person.positionId ? dir.positions.get(person.positionId) : undefined
  const chain: PersonRef[] = []
  for (let current = leaderRef(person, dir); current; ) {
    if (chain.some((link) => link.id === current?.id)) break
    chain.push(current)
    const next = dir.people.get(current.id)
    current = next ? leaderRef(next, dir) : null
  }
  const notGone = (candidate: Person) => candidate.status !== 'offboarded'
  const reports = people
    .filter((candidate) => candidate.leaderId === person.id && notGone(candidate))
    .sort((a, b) => collator.compare(a.name, b.name))
    .map((report) => personRef(report, dir))
  const teamSize = people.filter(
    (candidate) => notGone(candidate) && isLeaderOf(person.id, candidate.id, lines),
  ).length
  const readable = profileFields.filter((entry) => canRead(viewer, person.id, entry.tier, lines))
  const fields = await Promise.all(
    readable.map(async (entry) => ({
      field: entry.field,
      tier: entry.tier,
      value: await source.readField(viewer, person.id, entry.field, profilePurpose),
    })),
  )
  return {
    person: {
      id: person.id,
      name: person.name,
      preferredName: person.preferredName,
      workEmail: person.workEmail,
      status: person.status,
      startDate: person.startDate,
      endDate: person.endDate,
      positionTitle: position?.title ?? null,
      level: position?.level ?? null,
      teamName: person.teamId ? (dir.teams.get(person.teamId)?.name ?? null) : null,
      arriving: isArriving(person, today),
    },
    leader: chain[0] ?? null,
    chain,
    reports,
    teamSize,
    relation:
      viewer.personId === person.id
        ? 'self'
        : isLeaderOf(viewer.personId, person.id, lines)
          ? 'leader'
          : 'other',
    fields,
    events,
  }
}
