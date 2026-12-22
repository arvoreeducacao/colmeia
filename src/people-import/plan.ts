import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { PersonFieldName } from '../core/fields.js'
import type { Person, PersonStatus, Position, Team, TimelineEvent } from '../core/types.js'
import type { TeamGuideEmployee, TeamGuideExport, TeamGuideTeam } from './teamguide.js'

export const importSource = 'teamguide'

export type CurrentCore = { people: Person[]; teams: Team[]; positions: Position[] }

export type ProblemKind =
  | 'missing_email'
  | 'invalid_email'
  | 'outside_domains'
  | 'duplicate_email'
  | 'unknown_leader'
  | 'several_leaders'
  | 'several_teams'
  | 'unknown_team'
  | 'leader_cycle'
  | 'no_start_date'
  | 'offboarded_without_exit'

export type Problem = { kind: ProblemKind; employeeId?: number; teamId?: number }

export type Change = { created: number; updated: number; unchanged: number }

export type FieldWrite = { personId: string; field: PersonFieldName; value: string }

export type ImportPlan = {
  teams: Team[]
  positions: Position[]
  people: Person[]
  fields: FieldWrite[]
  events: TimelineEvent[]
  problems: Problem[]
  changes: { teams: Change; positions: Change; people: Change }
  keptStatus: number
  untouchedPeople: number
}

export type PlanOptions = { today: string; allowedDomains: readonly string[] }

const keepsOwnStatus = new Set<PersonStatus>(['candidate_hired', 'onboarding'])

const exitTypes: Record<string, string> = {
  FIRED: 'Demissão pela empresa',
  LEFT: 'Pedido de demissão',
  CONTRACT_END: 'Fim de contrato',
  COMMON_AGREEMENT: 'Acordo entre as partes',
}

const emailSchema = z.email()

export function stableId(...parts: string[]): string {
  const bytes = createHash('sha256').update(parts.join('\u0000')).digest().subarray(0, 16)
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x50
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
  const hex = bytes.toString('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

const normalized = (value: string) => value.trim().toLowerCase()
const noonOf = (date: string) => `${date}T12:00:00.000Z`
const clip = (text: string) => (text.length > 280 ? `${text.slice(0, 279)}…` : text)

function uniqueBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T> {
  const counts = new Map<string, number>()
  for (const item of items) counts.set(key(item), (counts.get(key(item)) ?? 0) + 1)
  return new Map(items.filter((item) => counts.get(key(item)) === 1).map((item) => [key(item), item]))
}

function diff<T extends { id: string }>(planned: readonly T[], current: readonly T[]): Change {
  const byId = new Map(current.map((item) => [item.id, item]))
  const change: Change = { created: 0, updated: 0, unchanged: 0 }
  for (const item of planned) {
    const before = byId.get(item.id)
    if (!before) change.created++
    else if (sameEntity(before, item)) change.unchanged++
    else change.updated++
  }
  return change
}

export function sameEntity<T extends object>(a: T, b: T): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof T>
  return [...keys].every((key) => (a[key] ?? null) === (b[key] ?? null))
}

function latest<T extends { startDate: string | null }>(items: readonly T[]): T | undefined {
  return items.reduce<T | undefined>((best, item) => {
    if (!best) return item
    return (item.startDate ?? '') >= (best.startDate ?? '') ? item : best
  }, undefined)
}

function parentsFirst(teams: readonly TeamGuideTeam[]): TeamGuideTeam[] {
  const byId = new Map(teams.map((team) => [team.id, team]))
  const ordered: TeamGuideTeam[] = []
  const placed = new Set<number>()
  const place = (team: TeamGuideTeam, path: Set<number>) => {
    if (placed.has(team.id) || path.has(team.id)) return
    path.add(team.id)
    const parent = team.parentId === null ? undefined : byId.get(team.parentId)
    if (parent) place(parent, path)
    placed.add(team.id)
    ordered.push(team)
  }
  for (const team of teams) place(team, new Set())
  return ordered
}

function pickWinner(records: readonly TeamGuideEmployee[]): TeamGuideEmployee {
  return [...records].sort((a, b) => {
    if (a.resignated !== b.resignated) return a.resignated ? 1 : -1
    const admission = (b.admissionDate ?? '').localeCompare(a.admissionDate ?? '')
    return admission !== 0 ? admission : b.id - a.id
  })[0] as TeamGuideEmployee
}

export function planTeamGuideImport(
  source: TeamGuideExport,
  current: CurrentCore,
  options: PlanOptions,
): ImportPlan {
  const problems: Problem[] = []
  const domains = new Set(options.allowedDomains.map(normalized))
  const teamsBySourceId = new Map(source.teams.map((team) => [team.id, team]))
  const levelNames = new Map(source.roleLevels.map((level) => [level.id, level.name]))
  const resignationOf = new Map(source.resignations.map((resignation) => [resignation.employee, resignation]))

  const currentTeams = new Map(current.teams.map((team) => [team.id, team]))
  const currentTeamsByName = uniqueBy(current.teams, (team) => normalized(team.name))
  const sourceTeamNames = uniqueBy(source.teams, (team) => normalized(team.name))
  const teamIds = new Map<number, string>()
  for (const team of source.teams) {
    const stable = stableId(importSource, 'team', String(team.id))
    const byName = sourceTeamNames.has(normalized(team.name))
      ? currentTeamsByName.get(normalized(team.name))
      : undefined
    teamIds.set(team.id, currentTeams.has(stable) ? stable : (byName?.id ?? stable))
  }

  const groups = new Map<string, TeamGuideEmployee[]>()
  for (const employee of source.employees) {
    if (!employee.contactEmail) {
      problems.push({ kind: 'missing_email', employeeId: employee.id })
      continue
    }
    const email = normalized(employee.contactEmail)
    if (!emailSchema.safeParse(email).success) {
      problems.push({ kind: 'invalid_email', employeeId: employee.id })
      continue
    }
    groups.set(email, [...(groups.get(email) ?? []), employee])
  }

  const currentByEmail = new Map(current.people.map((person) => [normalized(person.workEmail), person]))
  const currentById = new Map(current.people.map((person) => [person.id, person]))
  const personIds = new Map<number, string>()
  const winners: { email: string; employee: TeamGuideEmployee; records: TeamGuideEmployee[] }[] = []
  for (const [email, records] of groups) {
    const winner = pickWinner(records)
    for (const record of records) {
      if (record !== winner) problems.push({ kind: 'duplicate_email', employeeId: record.id })
    }
    if (domains.size > 0 && !domains.has(email.slice(email.lastIndexOf('@') + 1))) {
      problems.push({ kind: 'outside_domains', employeeId: winner.id })
    }
    const stable = stableId(importSource, 'person', String(winner.id))
    const id = currentByEmail.get(email)?.id ?? stable
    for (const record of records) personIds.set(record.id, id)
    winners.push({ email, employee: winner, records })
  }

  const teamLeaders = new Set(source.teams.flatMap((team) => (team.leader ? [team.leader.id] : [])))
  const currentPositions = new Map(current.positions.map((position) => [position.id, position]))
  const nameKey = (title: string, level: string | null) => normalized(`${title}\u0000${level ?? ''}`)
  const currentPositionsByName = uniqueBy(
    current.positions.flatMap((position) =>
      [
        ...(position.mergedInto ? [] : [{ title: position.title, level: position.level }]),
        ...(position.formerNames ?? []),
      ]
        .map(({ title, level }) => nameKey(title, level))
        .filter((name, index, names) => names.indexOf(name) === index)
        .map((name) => ({ id: position.id, name })),
    ),
    (item) => item.name,
  )
  const positions = new Map<string, Position>()
  const positionOf = (employee: TeamGuideEmployee): string | null => {
    if (!employee.position) return null
    const levelId = latest(employee.roleLevelHistory)?.roleLevel ?? null
    const level = levelId === null ? null : (levelNames.get(levelId) ?? null)
    const stable = stableId(importSource, 'position', String(employee.position.id), String(levelId ?? 'none'))
    const found = currentPositions.has(stable)
      ? stable
      : (currentPositionsByName.get(nameKey(employee.position.name, level))?.id ?? stable)
    const id = currentPositions.get(found)?.mergedInto ?? found
    const leads = !employee.resignated && teamLeaders.has(employee.id)
    const known = positions.get(id)
    positions.set(id, {
      ...(currentPositions.get(id) ?? { id, title: employee.position.name, level }),
      track: leads || known?.track === 'leadership' ? 'leadership' : 'individual',
    })
    return id
  }

  const people = new Map<string, Person>()
  const fields: FieldWrite[] = []
  let keptStatus = 0
  for (const { email, employee } of winners) {
    const id = personIds.get(employee.id) as string
    const existing = currentById.get(id)
    const resignation = resignationOf.get(employee.id)

    let teamId: string | null = null
    let leaderId: string | null = null
    if (employee.resignated) {
      if (resignation?.lastTeam != null) teamId = teamIds.get(resignation.lastTeam) ?? null
    } else {
      const teams = employee.teams.filter((team) => teamsBySourceId.has(team.id))
      if (teams.length < employee.teams.length)
        problems.push({ kind: 'unknown_team', employeeId: employee.id })
      const leaders = employee.leaders.filter((leader) => leader.id !== employee.id)
      if (teams.length > 1) problems.push({ kind: 'several_teams', employeeId: employee.id })
      if (leaders.length > 1) problems.push({ kind: 'several_leaders', employeeId: employee.id })
      const leaderIds = new Set(leaders.map((leader) => leader.id))
      const team =
        teams.find((item) => {
          const lead = teamsBySourceId.get(item.id)?.leader?.id
          return lead !== undefined && leaderIds.has(lead)
        }) ?? teams[0]
      teamId = team ? (teamIds.get(team.id) ?? null) : null
      const teamLead = team ? teamsBySourceId.get(team.id)?.leader?.id : undefined
      const leader = leaders.find((item) => item.id === teamLead) ?? leaders[0]
      if (leader) {
        leaderId = personIds.get(leader.id) ?? null
        if (!leaderId) problems.push({ kind: 'unknown_leader', employeeId: employee.id })
      }
    }

    let status: PersonStatus = 'active'
    if (employee.resignated) status = 'offboarded'
    else if (
      employee.workleave?.startDate &&
      employee.workleave.startDate <= options.today &&
      (!employee.workleave.endDate || employee.workleave.endDate >= options.today)
    ) {
      status = 'on_leave'
    }
    if (status === 'active' && existing && keepsOwnStatus.has(existing.status)) {
      status = existing.status
      keptStatus++
    }
    if (employee.resignated && !resignation) {
      problems.push({ kind: 'offboarded_without_exit', employeeId: employee.id })
    }
    const startDate = employee.admissionDate ?? existing?.startDate ?? null
    if (!startDate) problems.push({ kind: 'no_start_date', employeeId: employee.id })

    people.set(id, {
      id,
      name: employee.name,
      preferredName: employee.socialName ?? existing?.preferredName ?? null,
      workEmail: existing?.workEmail ?? email,
      positionId: positionOf(employee),
      teamId,
      leaderId,
      status,
      startDate,
      endDate: status === 'offboarded' ? (resignation?.date ?? null) : null,
      ...(existing ? { seniorityId: existing.seniorityId, seniorityName: existing.seniorityName } : {}),
    })

    const sealed: [PersonFieldName, string | null][] =
      status === 'offboarded'
        ? [
            ['exit_type', resignation ? (exitTypes[resignation.type] ?? resignation.type) : null],
            ['exit_reason', resignation?.reasonType ?? null],
          ]
        : [
            ['phone', employee.telephone],
            ['birth_date', employee.birthDate],
            ['address', employee.address],
          ]
    for (const [field, value] of sealed) if (value) fields.push({ personId: id, field, value })
  }

  const sourceIdOf = new Map(
    winners.map(({ employee }) => [personIds.get(employee.id) as string, employee.id]),
  )
  for (const start of people.values()) {
    const path: string[] = []
    let cursor: string | null = start.id
    while (cursor && !path.includes(cursor)) {
      path.push(cursor)
      cursor = people.get(cursor)?.leaderId ?? null
    }
    if (!cursor) continue
    const cycle = path.slice(path.indexOf(cursor))
    const breaker = cycle.sort((a, b) => (sourceIdOf.get(a) ?? 0) - (sourceIdOf.get(b) ?? 0))[0]
    const broken = breaker ? people.get(breaker) : undefined
    if (!broken) continue
    people.set(broken.id, { ...broken, leaderId: null })
    problems.push({ kind: 'leader_cycle', employeeId: sourceIdOf.get(broken.id) })
  }

  const teams = parentsFirst(source.teams).map((team): Team => {
    const leadId = team.leader ? (personIds.get(team.leader.id) ?? null) : null
    if (team.leader && !leadId) problems.push({ kind: 'unknown_leader', teamId: team.id })
    return {
      id: teamIds.get(team.id) as string,
      name: team.name,
      parentId: team.parentId === null ? null : (teamIds.get(team.parentId) ?? null),
      leadId,
    }
  })

  const ordered: Person[] = []
  const placed = new Set<string>()
  const place = (person: Person, path: Set<string>) => {
    if (placed.has(person.id) || path.has(person.id)) return
    path.add(person.id)
    const leader = person.leaderId ? people.get(person.leaderId) : undefined
    if (leader) place(leader, path)
    placed.add(person.id)
    ordered.push(person)
  }
  for (const person of people.values()) place(person, new Set())

  const events = winners.flatMap(({ employee, records }) =>
    records.flatMap((record) =>
      historyOf(record, personIds.get(employee.id) as string, {
        levelNames,
        teamsBySourceId,
        resignation: resignationOf.get(record.id),
      }),
    ),
  )

  const plannedPositions = [...positions.values()]
  return {
    teams,
    positions: plannedPositions,
    people: ordered,
    fields,
    events,
    problems,
    changes: {
      teams: diff(teams, current.teams),
      positions: diff(plannedPositions, current.positions),
      people: diff(ordered, current.people),
    },
    keptStatus,
    untouchedPeople: current.people.filter((person) => !people.has(person.id)).length,
  }
}

type HistoryContext = {
  levelNames: ReadonlyMap<number, string>
  teamsBySourceId: ReadonlyMap<number, TeamGuideTeam>
  resignation: TeamGuideExport['resignations'][number] | undefined
}

function historyOf(employee: TeamGuideEmployee, personId: string, context: HistoryContext): TimelineEvent[] {
  const event = (type: TimelineEvent['type'], date: string, summary: string, ...key: string[]) => ({
    id: stableId(importSource, type, String(employee.id), date, ...key),
    personId,
    type,
    occurredAt: noonOf(date),
    source: importSource,
    tier: 'general' as const,
    summary: clip(summary),
    ref: null,
  })

  const changes = new Map<string, { position?: string; level?: string; reasons: string[] }>()
  const at = (date: string) => {
    const found = changes.get(date) ?? { reasons: [] }
    changes.set(date, found)
    return found
  }
  for (const entry of employee.positionHistory) {
    if (entry.startDate) at(entry.startDate).position = entry.position.name
  }
  for (const entry of employee.roleLevelHistory) {
    if (!entry.startDate) continue
    const change = at(entry.startDate)
    change.level = context.levelNames.get(entry.roleLevel) ?? change.level
    if (entry.reason && !change.reasons.includes(entry.reason)) change.reasons.push(entry.reason)
  }
  const events: TimelineEvent[] = []
  for (const [date, change] of [...changes].sort(([a], [b]) => a.localeCompare(b))) {
    const parts = [
      change.position ? `Cargo: ${change.position}` : null,
      change.level ? `Nível: ${change.level}` : null,
    ].filter((part): part is string => part !== null)
    if (parts.length === 0) continue
    const reason = change.reasons.length > 0 ? ` (${change.reasons.join(', ')})` : ''
    events.push(event('position_changed', date, `${parts.join(' · ')}${reason}`))
  }

  const memberships = [
    ...employee.exMembers
      .map((member) => ({ team: member.team, start: member.memberStartDate, end: member.memberEndDate }))
      .sort((a, b) => (a.start ?? '').localeCompare(b.start ?? '')),
    ...(employee.resignated
      ? []
      : employee.teams.slice(0, 1).map((team) => ({ team: team.id, start: null, end: null }))),
  ]
  for (let index = 1; index < memberships.length; index++) {
    const previous = memberships[index - 1]
    const next = memberships[index]
    if (!previous || !next || previous.team === next.team) continue
    const team = context.teamsBySourceId.get(next.team)
    const date = next.start ?? previous.end
    if (!team || !date) continue
    events.push(event('team_changed', date, `Passou para o time ${team.name}`, String(next.team)))
  }

  if (context.resignation) {
    events.push(event('offboarded', context.resignation.date, 'Desligamento'))
  }
  return events
}
