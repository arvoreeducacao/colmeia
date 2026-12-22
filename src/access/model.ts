import type { Person } from '../core/types.js'

export type AccessSystem = { id: string; name: string; icon: string | null }

export type PackageItem = { systemId: string; scope: string | null }

export type AccessPackage = { positionId: string; items: PackageItem[] }

export type OwnPackage = { personId: string; positionId: string; items: PackageItem[] }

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
  accountRef: string | null
}

export type TaskState = 'open' | 'running' | 'done' | 'error'

export type Outsider = { email: string; markedBy: string; markedAt: string }

export type RevocationApproval = { personId: string; approvedBy: string; approvedAt: string }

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
  state: TaskState
  error: string | null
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

export const keepsAccessOf = (person: Pick<Person, 'status'>) => keepsAccess.has(person.status)

export function wantedItems(
  person: Person,
  packages: ReadonlyMap<string, AccessPackage>,
  own?: OwnPackage,
): PackageItem[] {
  if (!keepsAccess.has(person.status) || !person.positionId) return []
  if (own?.positionId === person.positionId) return own.items
  return packages.get(person.positionId)?.items ?? []
}

export function followPackageEdit(
  own: readonly PackageItem[],
  before: readonly PackageItem[],
  after: readonly PackageItem[],
): PackageItem[] {
  const had = new Map(before.map((item) => [item.systemId, item]))
  const has = new Set(after.map((item) => item.systemId))
  const edited = after.filter((item) => {
    const old = had.get(item.systemId)
    return !old || old.scope !== item.scope
  })
  const replaced = new Set(edited.map((item) => item.systemId))
  return [
    ...own.filter(({ systemId }) => !replaced.has(systemId) && (has.has(systemId) || !had.has(systemId))),
    ...edited,
  ]
}

export function planReconcile(input: {
  person: Person
  packages: ReadonlyMap<string, AccessPackage>
  own?: OwnPackage
  grants: readonly Grant[]
  openTasks: readonly AccessTask[]
  kept?: ReadonlySet<string>
}): ReconcilePlan {
  const { person, grants, openTasks } = input
  const leaving = !keepsAccess.has(person.status)
  const wanted = wantedItems(person, input.packages, input.own)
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
      if (input.kept?.has(grant.systemId)) continue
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

export type LiveReading = { id: string; name: string; holders: ReadonlySet<string> }

export function readCellState(
  person: Pick<Person, 'id' | 'status'>,
  reading: LiveReading,
  openTasks: readonly AccessTask[],
): CellState {
  const task = (action: AccessTask['action']) =>
    openTasks.some(
      (item) =>
        item.personId === person.id &&
        item.systemId === reading.id &&
        item.status === 'open' &&
        item.action === action,
    )
  if (reading.holders.has(person.id)) return keepsAccessOf(person) && !task('revoke') ? 'has' : 'remove'
  return keepsAccessOf(person) && task('grant') ? 'add' : 'none'
}

export type PersonAccessItem = { systemId: string; name: string }

export type PendingAccessItem = PersonAccessItem & { state: TaskState; error?: string }

export type PersonAccess = { pending: PendingAccessItem[]; granted: PersonAccessItem[] }

export function personAccessOf(
  personId: string,
  systems: readonly AccessSystem[],
  grants: readonly Grant[],
  tasks: readonly AccessTask[],
  readings: readonly LiveReading[] = [],
): PersonAccess {
  const names = new Map([
    ...systems.map((system) => [system.id, system.name] as const),
    ...readings.map((reading) => [reading.id, reading.name] as const),
  ])
  const read = new Map(readings.map((reading) => [reading.id, reading]))
  const holds = (systemId: string) => read.get(systemId)?.holders.has(personId) ?? false
  const items = (systemIds: Iterable<string>) =>
    [...new Set(systemIds)]
      .map((systemId) => ({ systemId, name: names.get(systemId) ?? systemId }))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR') || a.systemId.localeCompare(b.systemId))
  const pendingItems = (): PendingAccessItem[] => {
    const grantTasks = tasks.filter(
      (task) =>
        task.personId === personId &&
        task.status === 'open' &&
        task.action === 'grant' &&
        !holds(task.systemId),
    )
    return items(grantTasks.map((task) => task.systemId)).map((item) => {
      const task = grantTasks.find((entry) => entry.systemId === item.systemId)
      return task?.error
        ? { ...item, state: task.state, error: task.error }
        : { ...item, state: task?.state ?? 'open' }
    })
  }
  return {
    pending: pendingItems(),
    granted: items([
      ...grants
        .filter(
          (grant) => grant.personId === personId && grant.status === 'active' && !read.has(grant.systemId),
        )
        .map((grant) => grant.systemId),
      ...readings.filter((reading) => reading.holders.has(personId)).map((reading) => reading.id),
    ]),
  }
}
