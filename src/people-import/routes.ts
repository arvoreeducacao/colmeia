import { Hono } from 'hono'
import type { AuthEnv } from '../auth/middleware.js'
import type { CoreStore } from '../core/store.js'
import type { Role } from '../core/types.js'
import { applyImportPlan, type CoreWriter, type WriteReport } from './apply.js'
import { type CurrentCore, type ImportPlan, type ProblemKind, planTeamGuideImport } from './plan.js'
import { teamGuideExportSchema } from './teamguide.js'

export const importerRoles: readonly Role[] = ['people_team', 'admin']

export type PeopleImportDeps = {
  core: CoreWriter & Pick<CoreStore, 'listPeople' | 'listTeams' | 'listPositions'>
  allowedDomains: readonly string[]
  today: () => string
  log?: (message: string) => void
}

export type ImportReport = {
  write: boolean
  people: ImportPlan['changes']['people'] & {
    active: number
    onLeave: number
    offboarded: number
    keptStatus: number
    untouched: number
  }
  teams: ImportPlan['changes']['teams'] & { total: number; withLead: number }
  positions: ImportPlan['changes']['positions'] & { total: number }
  leaders: number
  fields: number
  events: number
  problems: { rows: number; byKind: Partial<Record<ProblemKind, number>>; list: ImportPlan['problems'] }
  written?: WriteReport
}

export function localDay(now: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

export function summarize(plan: ImportPlan): Omit<ImportReport, 'write' | 'written'> {
  const count = (status: string) => plan.people.filter((person) => person.status === status).length
  const present = plan.people.filter((person) => person.status !== 'offboarded')
  const byKind: Partial<Record<ProblemKind, number>> = {}
  for (const problem of plan.problems) byKind[problem.kind] = (byKind[problem.kind] ?? 0) + 1
  const rows = new Set(plan.problems.map((problem) => `${problem.employeeId ?? ''}:${problem.teamId ?? ''}`))
  return {
    people: {
      ...plan.changes.people,
      active: count('active'),
      onLeave: count('on_leave'),
      offboarded: count('offboarded'),
      keptStatus: plan.keptStatus,
      untouched: plan.untouchedPeople,
    },
    teams: {
      ...plan.changes.teams,
      total: plan.teams.length,
      withLead: plan.teams.filter((team) => team.leadId).length,
    },
    positions: { ...plan.changes.positions, total: plan.positions.length },
    leaders: new Set(present.flatMap((person) => (person.leaderId ? [person.leaderId] : []))).size,
    fields: plan.fields.length,
    events: plan.events.length,
    problems: { rows: rows.size, byKind, list: plan.problems },
  }
}

export type PeopleImportRoutes = Hono<AuthEnv>

export function createPeopleImportRoutes(deps: PeopleImportDeps): PeopleImportRoutes {
  const app = new Hono<AuthEnv>()
  const log = deps.log ?? ((message: string) => console.log(message))

  app.post('/teamguide', async (c) => {
    const viewer = c.get('viewer')
    if (!viewer.roles.some((role) => importerRoles.includes(role))) return c.json({ error: 'forbidden' }, 403)
    const parsed = teamGuideExportSchema.safeParse(await c.req.json().catch(() => undefined))
    if (!parsed.success) return c.json({ error: 'invalid_export', issues: parsed.error.issues.length }, 400)
    const write = c.req.query('write') === 'true'
    const current: CurrentCore = {
      people: await deps.core.listPeople(),
      teams: await deps.core.listTeams(),
      positions: await deps.core.listPositions(),
    }
    const plan = planTeamGuideImport(parsed.data, current, {
      today: deps.today(),
      allowedDomains: deps.allowedDomains,
    })
    const report: ImportReport = { write, ...summarize(plan) }
    if (write) report.written = await applyImportPlan(plan, current, deps.core)
    log(
      `people import ${write ? 'write' : 'dry run'}: people ${plan.people.length}, teams ${plan.teams.length}, positions ${plan.positions.length}, events ${plan.events.length}, problems ${plan.problems.length}`,
    )
    return c.json(report)
  })

  return app
}
