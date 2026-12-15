import type { Person } from '../core/types.js'

export type AccessSystem = { id: string; name: string; icon: string | null }

export type PackageItem = { systemId: string; scope: string | null }

export type AccessPackage = { positionId: string; items: PackageItem[] }

export type Grant = {
  id: string
  personId: string
  systemId: string
  scope: string | null
  source: 'package' | 'manual'
  positionId: string | null
  status: 'active' | 'revoked'
  grantedAt: string
  revokedAt: string | null
}

export type TaskReason = 'joined' | 'position_changed' | 'package_changed' | 'offboarded' | 'requested'

export type AccessTask = {
  id: string
  personId: string
  systemId: string
  action: 'grant' | 'revoke'
  reason: TaskReason
  scope: string | null
  fromPositionId: string | null
  status: 'open' | 'done' | 'dismissed'
  createdAt: string
  closedAt: string | null
  closedBy: string | null
}

export type CellState = 'has' | 'add' | 'remove' | 'none'

export type TaskDraft = Pick<
  AccessTask,
  'personId' | 'systemId' | 'action' | 'reason' | 'scope' | 'fromPositionId'
>

export type ReconcilePlan = { open: TaskDraft[]; dismiss: string[] }

const keepsAccess = new Set<Person['status']>(['candidate_hired', 'onboarding', 'active', 'on_leave'])

export function wantedItems(person: Person, packages: ReadonlyMap<string, AccessPackage>): PackageItem[] {
  if (!keepsAccess.has(person.status) || !person.positionId) return []
  return packages.get(person.positionId)?.items ?? []
}

export function planReconcile(input: {
  person: Person
  packages: ReadonlyMap<string, AccessPackage>
  grants: readonly Grant[]
  openTasks: readonly AccessTask[]
}): ReconcilePlan {
  const { person, grants, openTasks } = input
  const leaving = !keepsAccess.has(person.status)
  const wanted = wantedItems(person, input.packages)
  const wantedIds = new Set(wanted.map((item) => item.systemId))
  const active = grants.filter((grant) => grant.personId === person.id && grant.status === 'active')
  const tasks = openTasks.filter((task) => task.personId === person.id && task.status === 'open')
  const openFor = (action: AccessTask['action'], systemId: string) =>
    tasks.some((task) => task.action === action && task.systemId === systemId)
  const plan: ReconcilePlan = { open: [], dismiss: [] }

  for (const task of tasks) {
    if (task.action === 'grant' && task.reason !== 'requested' && !wantedIds.has(task.systemId)) {
      plan.dismiss.push(task.id)
    }
    if (task.action === 'revoke' && task.reason !== 'requested' && wantedIds.has(task.systemId)) {
      plan.dismiss.push(task.id)
    }
  }

  const hadAccess = active.length > 0
  for (const item of wanted) {
    if (active.some((grant) => grant.systemId === item.systemId) || openFor('grant', item.systemId)) continue
    plan.open.push({
      personId: person.id,
      systemId: item.systemId,
      action: 'grant',
      reason: hadAccess ? 'position_changed' : 'joined',
      scope: item.scope,
      fromPositionId: null,
    })
  }

  for (const grant of active) {
    if (openFor('revoke', grant.systemId)) continue
    if (leaving) {
      plan.open.push(revokeDraft(grant, 'offboarded'))
      continue
    }
    if (grant.source === 'package' && !wantedIds.has(grant.systemId)) {
      plan.open.push(
        revokeDraft(grant, grant.positionId === person.positionId ? 'package_changed' : 'position_changed'),
      )
    }
  }
  return plan
}

function revokeDraft(grant: Grant, reason: TaskReason): TaskDraft {
  return {
    personId: grant.personId,
    systemId: grant.systemId,
    action: 'revoke',
    reason,
    scope: grant.scope,
    fromPositionId: grant.positionId,
  }
}

export function cellState(
  personId: string,
  systemId: string,
  grants: readonly Grant[],
  openTasks: readonly AccessTask[],
): CellState {
  const task = openTasks.find(
    (item) => item.personId === personId && item.systemId === systemId && item.status === 'open',
  )
  if (task) return task.action === 'grant' ? 'add' : 'remove'
  const has = grants.some(
    (grant) => grant.personId === personId && grant.systemId === systemId && grant.status === 'active',
  )
  return has ? 'has' : 'none'
}

export type PersonAccessItem = { systemId: string; name: string }

export type PersonAccess = { pending: PersonAccessItem[]; granted: PersonAccessItem[] }

export function personAccessOf(
  personId: string,
  systems: readonly AccessSystem[],
  grants: readonly Grant[],
  tasks: readonly AccessTask[],
): PersonAccess {
  const names = new Map(systems.map((system) => [system.id, system.name]))
  const items = (systemIds: Iterable<string>) =>
    [...new Set(systemIds)]
      .map((systemId) => ({ systemId, name: names.get(systemId) ?? systemId }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.systemId.localeCompare(b.systemId))
  return {
    pending: items(
      tasks
        .filter((task) => task.personId === personId && task.status === 'open' && task.action === 'grant')
        .map((task) => task.systemId),
    ),
    granted: items(
      grants
        .filter((grant) => grant.personId === personId && grant.status === 'active')
        .map((grant) => grant.systemId),
    ),
  }
}
