import { Hono } from 'hono'
import { z } from 'zod'
import type { AuthEnv } from '../auth/middleware.js'
import type { Role, Viewer } from '../core/types.js'
import type { DoneAction } from './actions.js'

export const workAreas = [
  'openings',
  'enter_and_leave',
  'probation',
  'leadership',
  'climate',
  'performance',
] as const
export type WorkArea = (typeof workAreas)[number]

const areaOfAgent: Record<string, WorkArea> = {
  recruiting: 'openings',
  admission: 'enter_and_leave',
  'flows:admission': 'enter_and_leave',
  offboarding: 'enter_and_leave',
  'flows:offboarding': 'enter_and_leave',
  probation: 'probation',
  conversations: 'leadership',
  pulse: 'climate',
  performance_review: 'performance',
}

const peopleTeam: readonly Role[] = ['people_team']
const peopleTeamOrAdmin: readonly Role[] = ['people_team', 'admin']

const areaRoles: Record<WorkArea, readonly Role[]> = {
  openings: ['people_team', 'payroll', 'admin'],
  enter_and_leave: peopleTeamOrAdmin,
  probation: peopleTeam,
  leadership: peopleTeam,
  climate: peopleTeamOrAdmin,
  performance: peopleTeam,
}

export function visibleAreas(viewer: Viewer): WorkArea[] {
  return workAreas.filter((area) => areaRoles[area].some((role) => viewer.roles.includes(role)))
}

export function agentsOf(areas: readonly WorkArea[]): string[] {
  return Object.entries(areaOfAgent)
    .filter(([, area]) => areas.includes(area))
    .map(([agent]) => agent)
}

export const workItemSchema = z.object({
  area: z.enum(workAreas),
  agent: z.string(),
  action: z.string(),
  count: z.number().int().positive(),
  lastAt: z.string(),
  subjectRef: z.string().nullable(),
})
export type WorkItem = z.infer<typeof workItemSchema>

export const workSchema = z.object({ since: z.string(), items: z.array(workItemSchema) })
export type Work = z.infer<typeof workSchema>

export function summarizeWork(actions: readonly DoneAction[]): WorkItem[] {
  const groups = new Map<string, { item: WorkItem; subjects: Set<string> }>()
  for (const action of actions) {
    const area = areaOfAgent[action.agent]
    if (!area) continue
    const key = `${action.agent}|${action.action}`
    const group = groups.get(key)
    if (group) {
      group.item.count += 1
      if (action.occurredAt > group.item.lastAt) group.item.lastAt = action.occurredAt
      group.subjects.add(action.subjectRef)
      continue
    }
    groups.set(key, {
      item: {
        area,
        agent: action.agent,
        action: action.action,
        count: 1,
        lastAt: action.occurredAt,
        subjectRef: null,
      },
      subjects: new Set([action.subjectRef]),
    })
  }
  return [...groups.values()]
    .map(({ item, subjects }) => ({
      ...item,
      subjectRef: subjects.size === 1 ? ([...subjects][0] ?? null) : null,
    }))
    .sort((left, right) => right.lastAt.localeCompare(left.lastAt))
}

const zone = 'America/Sao_Paulo'

export function startOfYesterday(now: Date): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value)
  const today = Date.UTC(pick('year'), pick('month') - 1, pick('day'))
  const yesterday = new Date(today - 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  return new Date(`${yesterday}T03:00:00.000Z`).toISOString()
}

export type WorkSource = { done(agents: readonly string[], since: string): Promise<DoneAction[]> }

export function createAgentWorkApi(deps: { source: WorkSource; now?: () => Date }): Hono<AuthEnv> {
  const now = deps.now ?? (() => new Date())
  const api = new Hono<AuthEnv>()
  api.get('/', async (c) => {
    const areas = visibleAreas(c.get('viewer'))
    if (areas.length === 0) return c.json({ error: 'forbidden' }, 403)
    const since = startOfYesterday(now())
    const actions = await deps.source.done(agentsOf(areas), since)
    return c.json({ since, items: summarizeWork(actions) } satisfies Work)
  })
  return api
}
