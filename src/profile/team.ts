import { z } from 'zod'
import { directReports } from '../core/org.js'
import { type Person, type Position, personStatusSchema, type Team } from '../core/types.js'
import { peopleGroup, personRefSchema } from './profile.js'
import { reportingLines } from './source.js'

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const collator = new Intl.Collator('pt-BR')

export const teamMemberGroups = ['active', 'on_leave', 'arriving'] as const

export const teamMemberSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  preferredName: z.string().nullable(),
  positionTitle: z.string().nullable(),
  teamName: z.string().nullable(),
  status: personStatusSchema,
  startDate: calendarDate.nullable(),
  group: z.enum(teamMemberGroups),
  reportsCount: z.number().int().nonnegative(),
})
export type TeamMember = z.infer<typeof teamMemberSchema>

export const teamSectionSchema = z.object({
  leader: personRefSchema,
  direct: z.boolean(),
  people: z.array(teamMemberSchema),
})
export type TeamSection = z.infer<typeof teamSectionSchema>

export const myTeamSchema = z.object({
  size: z.number().int().nonnegative(),
  sections: z.array(teamSectionSchema),
})
export type MyTeam = z.infer<typeof myTeamSchema>

export function buildMyTeam(input: {
  people: Person[]
  teams: Team[]
  positions: Position[]
  viewerId: string
  today: string
}): MyTeam {
  const people = new Map(input.people.map((person) => [person.id, person]))
  const teams = new Map(input.teams.map((team) => [team.id, team]))
  const positions = new Map(input.positions.map((position) => [position.id, position]))
  const lines = reportingLines(input.people)
  const title = (person: Person) =>
    person.positionId ? (positions.get(person.positionId)?.title ?? null) : null
  const current = (personId: string) => {
    const person = people.get(personId)
    if (!person) return undefined
    const group = peopleGroup(person, input.today)
    return group && group !== 'left' ? { person, group } : undefined
  }
  const reportsOf = (leaderId: string) =>
    directReports(leaderId, lines)
      .flatMap((personId) => current(personId) ?? [])
      .sort((a, b) => collator.compare(a.person.name, b.person.name))

  const sections: TeamSection[] = []
  const seen = new Set<string>([input.viewerId])
  const visit = (leaderId: string, direct: boolean) => {
    const leader = people.get(leaderId)
    const members = reportsOf(leaderId).filter(({ person }) => !seen.has(person.id))
    if (!leader || members.length === 0) return
    for (const { person } of members) seen.add(person.id)
    sections.push({
      leader: { id: leader.id, name: leader.name, positionTitle: title(leader) },
      direct,
      people: members.map(({ person, group }) => ({
        id: person.id,
        name: person.name,
        preferredName: person.preferredName,
        positionTitle: title(person),
        teamName: person.teamId ? (teams.get(person.teamId)?.name ?? null) : null,
        status: person.status,
        startDate: person.startDate,
        group,
        reportsCount: reportsOf(person.id).length,
      })),
    })
    for (const { person } of members) visit(person.id, false)
  }
  visit(input.viewerId, true)
  return { size: seen.size - 1, sections }
}
