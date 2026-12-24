import { z } from 'zod'
import { COMPANY_GROUP, shownGroups } from '../core/groups.js'
import type { Person, Team } from '../core/types.js'

const calendarDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)

export const WINDOW_DAYS = 90
export const STUCK_DAYS = 7
export const VACATION_SOON_DAYS = 30
export const VACATION_NUDGE_DAYS = 60
export const PULSE_LOW_SHARE = 0.5
export const NOTE_EVERY_DAYS = 7
export const MAX_FINDINGS = 3

const teamCountSchema = z.object({
  id: z.string(),
  name: z.string(),
  now: z.number().int(),
  before: z.number().int(),
})
const teamMovementSchema = z.object({
  id: z.string(),
  name: z.string(),
  admissions: z.number().int(),
  exits: z.number().int(),
  previousExits: z.number().int(),
})

export const stageFunnelSchema = z.object({
  key: z.string(),
  name: z.string(),
  owner: z.enum(['agent', 'people_team', 'leader']).nullable().default(null),
  reached: z.number().int(),
  now: z.number().int(),
  medianDays: z.number().nullable(),
  stuck: z.number().int(),
})
export type StageFunnel = z.infer<typeof stageFunnelSchema>

export const openingFunnelSchema = z.object({
  id: z.string(),
  title: z.string(),
  team: z.string().nullable(),
  applications: z.number().int(),
  active: z.number().int(),
  hired: z.number().int(),
  medianDaysToHire: z.number().nullable(),
  stages: z.array(stageFunnelSchema),
})
export type OpeningFunnel = z.infer<typeof openingFunnelSchema>

export const paceCuts = ['area', 'seniority', 'workplace'] as const
export type PaceCut = (typeof paceCuts)[number]
export const MIN_OPENINGS = 5
export const SLOWEST_OPENINGS = 5

export const hiringPaceSchema = z.object({
  since: z.string(),
  openings: z.number().int(),
  medianDays: z.number().nullable(),
  minimum: z.number().int(),
  cuts: z.array(
    z.object({
      key: z.enum(paceCuts),
      groups: z.array(
        z.object({ name: z.string(), openings: z.number().int(), medianDays: z.number().nullable() }),
      ),
    }),
  ),
  slowest: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      area: z.string().nullable(),
      closedAt: z.string(),
      days: z.number(),
      paused: z.boolean(),
    }),
  ),
  reply: z
    .object({ applications: z.number().int(), medianDays: z.number(), slowDays: z.number() })
    .nullable(),
})
export type HiringPace = z.infer<typeof hiringPaceSchema>

export const indicatorsSchema = z.object({
  asOf: calendarDate,
  windowDays: z.number().int(),
  headcount: z.object({ now: z.number().int(), before: z.number().int(), teams: z.array(teamCountSchema) }),
  movement: z.object({
    admissions: z.number().int(),
    exits: z.number().int(),
    previousExits: z.number().int(),
    exitTypes: z
      .object({ voluntary: z.number().int(), involuntary: z.number().int(), unknown: z.number().int() })
      .nullable(),
    teams: z.array(teamMovementSchema),
  }),
  tenure: z.object({
    medianMonths: z.number().nullable(),
    underOneYear: z.number().int(),
    oneToThreeYears: z.number().int(),
    overThreeYears: z.number().int(),
  }),
  recruiting: z.object({ openings: z.array(openingFunnelSchema), pace: hiringPaceSchema.nullable() }),
  leadership: z.object({
    leaders: z.number().int(),
    leadersLate: z.number().int(),
    peopleLate: z.number().int(),
    limitDays: z.number().int(),
  }),
  climate: z.object({
    latest: z
      .object({
        id: z.string(),
        name: z.string(),
        status: z.string(),
        invited: z.number().int(),
        answered: z.number().int(),
      })
      .nullable(),
  }),
  vacations: z.object({ due: z.number().int(), soon: z.number().int(), unscheduled: z.number().int() }),
})
export type Indicators = z.infer<typeof indicatorsSchema>

export const findingKinds = [
  'exits_up',
  'opening_stuck',
  'vacation_due',
  'pulse_low',
  'leaders_late',
] as const
export type FindingKind = (typeof findingKinds)[number]
export const findingStatuses = ['proposed', 'approved', 'dismissed', 'informed'] as const
export type FindingStatus = (typeof findingStatuses)[number]

const personRefSchema = z.object({ id: z.string(), name: z.string() })

export const findingActionSchema = z.object({ kind: z.literal('nudge_leader'), leader: personRefSchema })
export type FindingAction = z.infer<typeof findingActionSchema>

export const findingSchema = z.object({
  id: z.string(),
  kind: z.enum(findingKinds),
  params: z.record(z.string(), z.union([z.string(), z.number()])),
  action: findingActionSchema.nullable(),
  status: z.enum(findingStatuses),
  decidedBy: z.string().nullable(),
  decidedAt: z.string().nullable(),
  sent: z.boolean().nullable(),
  message: z.string().nullable(),
})
export type Finding = z.infer<typeof findingSchema>

export const noteSchema = z.object({
  id: z.string(),
  week: calendarDate,
  createdAt: z.string(),
  findings: z.array(findingSchema),
})
export type Note = z.infer<typeof noteSchema>

export const insightsSchema = z.object({ indicators: indicatorsSchema, note: noteSchema.nullable() })
export type Insights = z.infer<typeof insightsSchema>

export type FunnelApplication = {
  stage: string
  status: 'active' | 'rejected' | 'hired' | 'withdrawn'
  createdAt: string
  moves: { from: string; to: string; at: string }[]
  hiredAt: string | null
}

export type FunnelOpening = {
  id: string
  title: string
  team: string | null
  status: string
  hiringManagerId: string
  stages: { key: string; name: string; owner?: 'agent' | 'people_team' | 'leader' | null }[]
  applications: FunnelApplication[]
}

export type HiringPaceFacts = {
  openings: {
    id: string
    title: string
    area: string | null
    seniority: string | null
    workplace: string | null
    openedAt: string
    closedAt: string
    paused: boolean
  }[]
  replies: { applications: number; medianDays: number | null; slowDays: number | null }
}

export type OverdueContacts = { limit: number; contacts: readonly { leaderId: string; personId: string }[] }

export type SurveyFact = {
  id: string
  name: string
  status: string
  closesOn: string
  invited: number
  answered: number
}

export type BalanceFact = { personId: string; deadline: string; scheduled: boolean; estimated?: boolean }

export type IndicatorInput = {
  today: string
  people: readonly Person[]
  teams: readonly Team[]
  exitTypes: ReadonlyMap<string, string | null> | null
  funnel: readonly FunnelOpening[]
  pace: HiringPaceFacts | null
  leaders: number
  overdue: OverdueContacts | null
  surveys: readonly SurveyFact[]
  balances: readonly BalanceFact[]
}

const DAY = 24 * 60 * 60 * 1000

export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

export function daysBetween(from: string, to: string): number {
  return (
    (Date.parse(to.length === 10 ? `${to}T00:00:00Z` : to) -
      Date.parse(from.length === 10 ? `${from}T00:00:00Z` : from)) /
    DAY
  )
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  const value =
    sorted.length % 2
      ? (sorted[middle] as number)
      : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2
  return Math.round(value * 10) / 10
}

export function employedOn(person: Person, date: string): boolean {
  if (person.status === 'candidate_hired' || !person.startDate || person.startDate > date) return false
  if (person.endDate && person.endDate < date) return false
  return !(person.status === 'offboarded' && !person.endDate)
}

const inWindow = (date: string | null, from: string, to: string) => date !== null && date > from && date <= to

export const voluntaryExitTypes = new Set(['Pedido de demissão'])

export function teamLevel(teams: readonly Team[]): Team[] {
  const ids = new Set(teams.map((team) => team.id))
  let level = teams.filter((team) => !team.parentId || !ids.has(team.parentId))
  const seen = new Set<string>()
  while (level.length === 1) {
    const only = level[0] as Team
    if (seen.has(only.id)) break
    seen.add(only.id)
    const children = teams.filter((team) => team.parentId === only.id)
    if (children.length === 0) break
    level = children
  }
  return level
}

export function groupOf(teams: readonly Team[], level: readonly Team[]): Map<string, string> {
  const byId = new Map(teams.map((team) => [team.id, team]))
  const tops = new Set(level.map((team) => team.id))
  const group = new Map<string, string>()
  for (const team of teams) {
    let current: Team | undefined = team
    const seen = new Set<string>()
    while (current && !tops.has(current.id) && current.parentId && !seen.has(current.id)) {
      seen.add(current.id)
      current = byId.get(current.parentId)
    }
    if (current && tops.has(current.id)) group.set(team.id, current.id)
  }
  return group
}

export function teamLabels(
  level: readonly Team[],
  teams: readonly Team[],
  people: readonly Pick<Person, 'id' | 'name' | 'preferredName'>[],
): Map<string, string> {
  const byId = new Map(teams.map((team) => [team.id, team]))
  const personName = new Map(people.map((person) => [person.id, person.preferredName ?? person.name]))
  const parentName = (team: Team) => (team.parentId ? (byId.get(team.parentId)?.name ?? null) : null)
  const leaderName = (team: Team) => (team.leadId ? (personName.get(team.leadId) ?? null) : null)
  const distinct = (values: (string | null)[]) =>
    values.every((value) => value !== null) && new Set(values).size === values.length
  const labels = new Map(level.map((team) => [team.id, team.name]))
  const byName = new Map<string, Team[]>()
  for (const team of level) byName.set(team.name, [...(byName.get(team.name) ?? []), team])
  for (const [name, same] of byName) {
    if (same.length < 2) continue
    const parents = same.map(parentName)
    const leaders = same.map(leaderName)
    same.forEach((team, index) => {
      const extra = distinct(parents)
        ? parents[index]
        : distinct(leaders)
          ? leaders[index]
          : String(index + 1)
      labels.set(team.id, `${name} · ${extra}`)
    })
  }
  return labels
}

function teamMovement(input: IndicatorInput, before: string, earlier: string) {
  const level = teamLevel(input.teams)
  const group = groupOf(input.teams, level)
  const labels = teamLabels(level, input.teams, input.people)
  const company = level.length === 1 && !level[0]?.parentId
  const members = new Map<string | null, number>()
  for (const person of input.people) {
    if (!employedOn(person, input.today)) continue
    members.set(person.teamId, (members.get(person.teamId) ?? 0) + 1)
  }
  const shown = shownGroups(input.teams, members)
  const rows = level
    .filter((team) => shown.has(team.id))
    .map((team) => {
      const people = input.people.filter((person) => person.teamId && group.get(person.teamId) === team.id)
      return {
        id: team.id,
        name: labels.get(team.id) ?? team.name,
        company,
        now: people.filter((person) => employedOn(person, input.today)).length,
        before: people.filter((person) => employedOn(person, before)).length,
        admissions: people.filter((person) => inWindow(person.startDate, before, input.today)).length,
        exits: people.filter((person) => inWindow(person.endDate, before, input.today)).length,
        previousExits: people.filter((person) => inWindow(person.endDate, earlier, before)).length,
        leadId: team.leadId,
      }
    })
    .sort((a, b) => b.now - a.now || a.name.localeCompare(b.name))
  return { rows, companyShown: shown.has(COMPANY_GROUP) }
}

export function hiringPace(facts: HiringPaceFacts | null): HiringPace | null {
  if (!facts || facts.openings.length === 0) return null
  const timed = facts.openings.map((opening) => ({
    ...opening,
    days: daysBetween(opening.openedAt, opening.closedAt),
  }))
  const enough = (days: readonly number[]) => (days.length >= MIN_OPENINGS ? median(days) : null)
  const cuts = paceCuts.flatMap((key) => {
    const byName = new Map<string, number[]>()
    for (const opening of timed) {
      const name = opening[key]
      if (name) byName.set(name, [...(byName.get(name) ?? []), opening.days])
    }
    if (byName.size === 0) return []
    const groups = [...byName]
      .map(([name, days]) => ({ name, openings: days.length, medianDays: enough(days) }))
      .sort(
        (a, b) =>
          (b.medianDays ?? -1) - (a.medianDays ?? -1) ||
          b.openings - a.openings ||
          a.name.localeCompare(b.name, 'pt-BR'),
      )
    return [{ key, groups }]
  })
  const { applications, medianDays, slowDays } = facts.replies
  return {
    since: timed.map((opening) => opening.closedAt).sort()[0] ?? '',
    openings: timed.length,
    medianDays: enough(timed.map((opening) => opening.days)),
    minimum: MIN_OPENINGS,
    cuts,
    slowest: [...timed]
      .sort((a, b) => b.days - a.days)
      .slice(0, SLOWEST_OPENINGS)
      .map(({ id, title, area, closedAt, days, paused }) => ({ id, title, area, closedAt, days, paused })),
    reply:
      applications >= MIN_OPENINGS && medianDays !== null && slowDays !== null
        ? { applications, medianDays, slowDays }
        : null,
  }
}

export function stageFunnels(opening: FunnelOpening, today: string): StageFunnel[] {
  const index = new Map(opening.stages.map((stage, position) => [stage.key, position]))
  return opening.stages.map((stage, position) => {
    const durations: number[] = []
    let reached = 0
    let now = 0
    let stuck = 0
    for (const application of opening.applications) {
      const furthest = Math.max(
        index.get(application.stage) ?? 0,
        ...application.moves.map((move) => index.get(move.to) ?? 0),
      )
      if (furthest >= position) reached += 1
      const entered =
        position === 0
          ? application.createdAt
          : ([...application.moves].reverse().find((move) => move.to === stage.key)?.at ?? null)
      const left = application.moves.find(
        (move) => move.from === stage.key && (!entered || move.at >= entered),
      )
      if (entered && left) durations.push(daysBetween(entered, left.at))
      if (application.status === 'active' && application.stage === stage.key) {
        now += 1
        const since = entered ?? application.createdAt
        if (daysBetween(since.slice(0, 10), today) > STUCK_DAYS) stuck += 1
      }
    }
    return {
      key: stage.key,
      name: stage.name,
      owner: stage.owner ?? null,
      reached,
      now,
      medianDays: median(durations),
      stuck,
    }
  })
}

export function openingFunnel(opening: FunnelOpening, today: string): OpeningFunnel {
  const hired = opening.applications.filter((application) => application.status === 'hired')
  return {
    id: opening.id,
    title: opening.title,
    team: opening.team,
    applications: opening.applications.length,
    active: opening.applications.filter((application) => application.status === 'active').length,
    hired: hired.length,
    medianDaysToHire: median(
      hired.flatMap((application) =>
        application.hiredAt ? [daysBetween(application.createdAt, application.hiredAt)] : [],
      ),
    ),
    stages: stageFunnels(opening, today),
  }
}

export function computeIndicators(input: IndicatorInput): Indicators {
  const before = addDays(input.today, -WINDOW_DAYS)
  const earlier = addDays(before, -WINDOW_DAYS)
  const employed = input.people.filter((person) => employedOn(person, input.today))
  const exited = input.people.filter((person) => inWindow(person.endDate, before, input.today))
  const teams = teamMovement(input, before, earlier)
  const tenures = employed.flatMap((person) =>
    person.startDate ? [daysBetween(person.startDate, input.today) / 30.4375] : [],
  )
  const exitTypes = input.exitTypes
    ? exited.reduce(
        (counts, person) => {
          const type = input.exitTypes?.get(person.id) ?? null
          if (type === null) counts.unknown += 1
          else if (voluntaryExitTypes.has(type)) counts.voluntary += 1
          else counts.involuntary += 1
          return counts
        },
        { voluntary: 0, involuntary: 0, unknown: 0 },
      )
    : null
  const latest = [...input.surveys].sort((a, b) => b.closesOn.localeCompare(a.closesOn))[0] ?? null
  const unscheduled = input.balances.filter((balance) => !balance.scheduled)
  const overdue = input.overdue?.contacts ?? []
  return {
    asOf: input.today,
    windowDays: WINDOW_DAYS,
    headcount: {
      now: employed.length,
      before: input.people.filter((person) => employedOn(person, before)).length,
      teams: teams.rows.map(({ id, name, now, before: then }) => ({ id, name, now, before: then })),
    },
    movement: {
      admissions: input.people.filter((person) => inWindow(person.startDate, before, input.today)).length,
      exits: exited.length,
      previousExits: input.people.filter((person) => inWindow(person.endDate, earlier, before)).length,
      exitTypes: exited.length >= 5 ? exitTypes : null,
      teams: teams.rows.map(({ id, name, admissions, exits, previousExits }) => ({
        id,
        name,
        admissions,
        exits,
        previousExits,
      })),
    },
    tenure: {
      medianMonths: median(tenures),
      underOneYear: tenures.filter((months) => months < 12).length,
      oneToThreeYears: tenures.filter((months) => months >= 12 && months < 36).length,
      overThreeYears: tenures.filter((months) => months >= 36).length,
    },
    recruiting: {
      openings: input.funnel
        .filter((opening) => opening.status === 'open')
        .map((opening) => openingFunnel(opening, input.today)),
      pace: hiringPace(input.pace),
    },
    leadership: {
      leaders: input.leaders,
      leadersLate: new Set(overdue.map((item) => item.leaderId)).size,
      peopleLate: new Set(overdue.map((item) => item.personId)).size,
      limitDays: input.overdue?.limit ?? 30,
    },
    climate: {
      latest: latest
        ? {
            id: latest.id,
            name: latest.name,
            status: latest.status,
            invited: latest.invited,
            answered: latest.answered,
          }
        : null,
    },
    vacations: {
      due: input.balances.length,
      soon: input.balances.filter(
        (balance) => daysBetween(input.today, balance.deadline) <= VACATION_SOON_DAYS,
      ).length,
      unscheduled: unscheduled.length,
    },
  }
}

const exitsParams = (team: { name: string; company: boolean; exits: number; previousExits: number }) => ({
  team: team.company ? COMPANY_SUBJECT : team.name,
  scope: team.company ? 'company' : 'team',
  exits: team.exits,
  before: team.previousExits,
  days: WINDOW_DAYS,
})

export const COMPANY_SUBJECT = 'a empresa'

export const exitsRising = (team: { exits: number; previousExits: number }) =>
  team.exits >= 2 && team.exits > team.previousExits

type Candidate = Omit<Finding, 'status' | 'decidedBy' | 'decidedAt' | 'sent'> & { weight: number }

const nameOf = (person: Pick<Person, 'name' | 'preferredName'>) => person.preferredName ?? person.name

export function findFindings(input: IndicatorInput, indicators: Indicators): Finding[] {
  const byId = new Map(input.people.map((person) => [person.id, person]))
  const leaderRef = (id: string | null) => {
    const person = id ? byId.get(id) : undefined
    return person && person.status !== 'offboarded' ? { id: person.id, name: nameOf(person) } : null
  }
  const before = addDays(input.today, -WINDOW_DAYS)
  const earlier = addDays(before, -WINDOW_DAYS)
  const candidates: Candidate[] = []
  for (const team of teamMovement(input, before, earlier).rows) {
    if (!exitsRising(team)) continue
    const leader = leaderRef(team.leadId)
    candidates.push({
      id: `exits_up:${team.id}`,
      kind: 'exits_up',
      params: exitsParams(team),
      action: leader ? { kind: 'nudge_leader', leader } : null,
      weight: 50 + team.exits,
    })
  }
  for (const opening of input.funnel.filter((item) => item.status === 'open')) {
    const funnel = openingFunnel(opening, input.today)
    const worst = [...funnel.stages].sort((a, b) => b.stuck - a.stuck)[0]
    if (!worst || worst.stuck === 0) continue
    const leader = leaderRef(opening.hiringManagerId)
    candidates.push({
      id: `opening_stuck:${opening.id}:${worst.key}`,
      kind: 'opening_stuck',
      params: { opening: opening.title, stage: worst.name, count: worst.stuck, days: STUCK_DAYS },
      action: leader ? { kind: 'nudge_leader', leader } : null,
      weight: 40 + worst.stuck,
    })
  }
  const dueByLeader = new Map<string, BalanceFact[]>()
  for (const balance of input.balances) {
    if (balance.scheduled || daysBetween(input.today, balance.deadline) > VACATION_NUDGE_DAYS) continue
    const leaderId = byId.get(balance.personId)?.leaderId
    if (!leaderId) continue
    dueByLeader.set(leaderId, [...(dueByLeader.get(leaderId) ?? []), balance])
  }
  for (const [leaderId, balances] of dueByLeader) {
    const leader = leaderRef(leaderId)
    if (!leader) continue
    const first = balances.map((balance) => balance.deadline).sort()[0] as string
    candidates.push({
      id: `vacation_due:${leaderId}`,
      kind: 'vacation_due',
      params: {
        leader: leader.name,
        count: balances.length,
        first,
        days: VACATION_NUDGE_DAYS,
        estimated: balances.filter((balance) => balance.estimated).length,
      },
      action: { kind: 'nudge_leader', leader },
      weight: 30 + balances.length,
    })
  }
  const survey = indicators.climate.latest
  if (survey && survey.invited >= 5 && survey.answered / survey.invited < PULSE_LOW_SHARE) {
    candidates.push({
      id: `pulse_low:${survey.id}`,
      kind: 'pulse_low',
      params: {
        survey: survey.name,
        answered: survey.answered,
        invited: survey.invited,
        status: survey.status,
      },
      action: null,
      weight: 20,
    })
  }
  if (indicators.leadership.leadersLate > 0) {
    candidates.push({
      id: 'leaders_late',
      kind: 'leaders_late',
      params: {
        leaders: indicators.leadership.leadersLate,
        people: indicators.leadership.peopleLate,
        days: indicators.leadership.limitDays,
      },
      action: null,
      weight: 10 + indicators.leadership.leadersLate,
    })
  }
  return candidates
    .sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id))
    .slice(0, MAX_FINDINGS)
    .map(({ weight: _weight, ...finding }) => ({
      ...finding,
      status: finding.action ? 'proposed' : 'informed',
      decidedBy: null,
      message: null,
      decidedAt: null,
      sent: null,
    }))
}

export function weekOf(today: string): string {
  const day = new Date(`${today}T00:00:00Z`).getUTCDay()
  return addDays(today, -((day + 6) % 7))
}

export function noteDue(latest: Pick<Note, 'createdAt'> | null, now: Date): boolean {
  return !latest || now.getTime() - Date.parse(latest.createdAt) >= NOTE_EVERY_DAYS * DAY
}

const estimatedNote = (count: number) =>
  count === 0
    ? ''
    : count === 1
      ? ' Um desses saldos é estimado: não veio da folha e pode mudar.'
      : ` ${count} desses saldos são estimados: não vieram da folha e podem mudar.`

export function nudgeText(finding: Finding, url: string): string | null {
  const p = finding.params
  switch (finding.kind) {
    case 'exits_up':
      return `Oi! O time de Gente notou ${p.exits} saídas ${p.scope === 'company' ? 'na empresa' : `no ${p.team}`} nos últimos ${p.days} dias, mais que no período anterior. Podemos marcar 30 minutos para entender o que está acontecendo? <${url}|Ver na Colmeia>`
    case 'opening_stuck':
      return p.count === 1
        ? `Oi! 1 candidatura da vaga ${p.opening} está parada em ${p.stage} há mais de ${p.days} dias. Consegue dar um retorno a ela nesta semana? <${url}|Abrir a vaga na Colmeia>`
        : `Oi! ${p.count} candidaturas da vaga ${p.opening} estão paradas em ${p.stage} há mais de ${p.days} dias. Consegue dar um retorno a elas nesta semana? <${url}|Abrir a vaga na Colmeia>`
    case 'vacation_due':
      return p.count === 1
        ? `Oi! 1 pessoa do seu time tem férias vencendo nos próximos ${p.days} dias e ainda sem data marcada.${p.estimated === 1 ? ' O saldo dela é estimado: não veio da folha e pode mudar.' : ''} Vale combinar a data com ela nesta semana. <${url}|Ver férias na Colmeia>`
        : `Oi! ${p.count} pessoas do seu time têm férias vencendo nos próximos ${p.days} dias e ainda sem data marcada.${estimatedNote(Number(p.estimated ?? 0))} Vale combinar as datas com elas nesta semana. <${url}|Ver férias na Colmeia>`
    default:
      return null
  }
}

const openStatuses = new Set<FindingStatus>(['proposed', 'informed'])

export function reconcileNote(
  note: Note,
  indicators: Indicators,
  teams: readonly { id: string; name: string; company: boolean; exits: number; previousExits: number }[],
  message: (finding: Finding) => string | null,
): Note {
  const byId = new Map(teams.map((team) => [team.id, team]))
  const findings = note.findings.flatMap((finding): Finding[] => {
    if (!openStatuses.has(finding.status)) return [finding]
    if (finding.kind !== 'exits_up')
      return [finding.action ? { ...finding, message: message(finding) } : finding]
    const team = byId.get(finding.id.slice('exits_up:'.length))
    if (!team || !exitsRising(team)) return []
    const params = { ...exitsParams(team), days: indicators.windowDays }
    const same = Object.entries(params).every(([key, value]) => finding.params[key] === value)
    if (same) return [finding]
    const updated = { ...finding, params }
    return [{ ...updated, message: updated.action ? message(updated) : null }]
  })
  return { ...note, findings }
}

export function movementTeams(input: IndicatorInput) {
  const before = addDays(input.today, -WINDOW_DAYS)
  return teamMovement(input, before, addDays(before, -WINDOW_DAYS)).rows
}
