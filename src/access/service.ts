import { asSeenBy } from '../core/leave.js'
import { isSelectable, positionLabel } from '../core/positions.js'
import type { Person, Viewer } from '../core/types.js'
import {
  type AccessPackage,
  type AccessSystem,
  type AccessTask,
  type CellState,
  cellState,
  followPackageEdit,
  type Grant,
  keepsAccessOf,
  type LiveReading,
  type PackageItem,
  type PersonAccess,
  personAccessOf,
  planReconcile,
  type ReconcilePlan,
  readCellState,
  type TaskReason,
  type TaskState,
} from './model.js'
import {
  type AccessExecutor,
  type AccessPeopleSource,
  type AccountReadingSource,
  DAILY_LIMIT,
  ExecutorFailure,
  type PeopleRegistry,
  type ReadSystem,
  type TimelineWriter,
  type UnregisteredAccount,
} from './ports.js'
import type { AccessRepository } from './repository.js'

export type AccessErrorCode =
  | 'forbidden'
  | 'not_found'
  | 'not_open'
  | 'unknown_system'
  | 'unknown_person'
  | 'unknown_position'
  | 'unknown_seniority'
  | 'unknown_team'
  | 'executor_failed'

export class AccessError extends Error {
  constructor(
    readonly code: AccessErrorCode,
    readonly reason?: string,
    readonly byHand = false,
  ) {
    super(reason ? `${code}: ${reason}` : code)
  }
}

export const limitReason =
  'O limite de pessoas do dia foi atingido, e o acesso continua aberto. A Colmeia tenta de novo sozinha a cada hora.'

const isExitRevoke = (task: AccessTask) => task.action === 'revoke' && task.reason === 'offboarded'
const waitsForLimit = (task: AccessTask) =>
  isExitRevoke(task) && task.status === 'open' && task.state === 'error' && task.error === limitReason

const failedInSystem = (task: AccessTask) =>
  isExitRevoke(task) && task.status === 'open' && task.state === 'error' && !waitsForLimit(task)

const genericFailure = 'Não deu para concluir no sistema. Tente de novo.'

export type RevocationHold = (personId: string, systemId: string) => Promise<boolean>

export type AccountCut =
  | { outcome: 'removed' | 'absent' }
  | { outcome: 'by_hand'; reason: string | null }
  | { outcome: 'failed'; reason: string; code?: string }

export type RevocationRun = { done: number; failed: number }

export type FailedRevocations = {
  approved: boolean
  failed: { systemId: string; name: string; reason: string }[]
}

export type RevocationRetry = { done: string[]; failed: string[]; byHand: string[] }

export type LeftoverRemoval = { done: number; byHand: number; failed: number }

export type PersonNote =
  | { kind: 'left'; date: string | null }
  | { kind: 'joining'; date: string }
  | { kind: 'moved'; fromPositionId: string | null; toPositionId: string | null }

type NamedItem = PackageItem & { name: string }

export type AccessBoardRow = {
  id: string
  name: string
  positionId: string | null
  teamId: string | null
  status: Person['status']
  note: PersonNote | null
  cells: Record<string, CellState>
  tasks: Record<string, string>
  taskStates: Record<string, { state: TaskState; error: string | null }>
}

export type UnregisteredPerson = UnregisteredAccount & { outside: boolean }

export type Registration = {
  email: string
  name: string
  positionId: string
  teamId: string
  leaderId: string | null
  startDate: string
  seniorityId?: string | null
}

export type BoardReading = Omit<ReadSystem, 'holders' | 'heldAs'>

export type AccessBoard = {
  systems: AccessSystem[]
  reading: BoardReading[]
  unregistered: UnregisteredPerson[]
  positions: { id: string; title: string; archived: boolean }[]
  packages: AccessPackage[]
  people: AccessBoardRow[]
  leftovers: {
    taskIds: string[]
    people: {
      id: string
      name: string
      reason: Extract<TaskReason, 'offboarded' | 'position_changed' | 'package_changed'>
    }[]
    accounts: {
      personId: string
      systemId: string
      held: { account: string; by: 'email' | 'alias' | 'name' | 'login' }[]
    }[]
  }
  pendingGrants: number
}

const managerRoles = new Set(['people_team', 'admin'])

export function canManageAccess(viewer: Viewer): boolean {
  return viewer.roles.some((role) => managerRoles.has(role))
}

const systemSummary = (action: 'grant' | 'revoke', system: string) =>
  action === 'grant' ? `Acesso ao ${system} liberado` : `Acesso ao ${system} retirado`

const byHandCodes = new Set(['check_by_hand', 'protected_account', 'no_work_email', 'needs_person'])

export class AccessService {
  private readonly queues = new Map<string, Promise<unknown>>()
  private held: RevocationHold = async () => false

  constructor(
    private readonly deps: {
      repository: AccessRepository
      people: AccessPeopleSource
      timeline: TimelineWriter
      readings?: AccountReadingSource
      executors?: readonly AccessExecutor[]
      executorsReady?: () => boolean
      readNow?: () => Promise<boolean>
      registry?: PeopleRegistry
      now?: () => Date
      newId?: () => string
    },
  ) {}

  async readNow(viewer: Viewer): Promise<'read' | 'busy' | 'off'> {
    this.guard(viewer)
    if (!this.deps.readNow) return 'off'
    return (await this.deps.readNow()) ? 'read' : 'busy'
  }

  private now() {
    return (this.deps.now ?? (() => new Date()))()
  }

  private newId() {
    return (this.deps.newId ?? (() => crypto.randomUUID()))()
  }

  private guard(viewer: Viewer) {
    if (!canManageAccess(viewer)) throw new AccessError('forbidden')
  }

  private serial<T>(key: string, work: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(key) ?? Promise.resolve()
    const next = previous.then(work, work)
    const settled = next.catch(() => undefined)
    this.queues.set(key, settled)
    void settled.then(() => {
      if (this.queues.get(key) === settled) this.queues.delete(key)
    })
    return next
  }

  private liveReadings(people: readonly Person[]): { all: ReadSystem[]; live: LiveReading[] } {
    const all = this.deps.readings?.view(people) ?? []
    return { all, live: all.filter((reading) => reading.readAt !== null) }
  }

  private async systemsWithReadings(): Promise<AccessSystem[]> {
    const saved = await this.deps.repository.listSystems()
    const read = (this.deps.readings?.view([]) ?? [])
      .filter((reading) => reading.state !== 'off' && !saved.some((system) => system.id === reading.id))
      .map((reading) => ({ id: reading.id, name: reading.name, icon: reading.icon }))
    return [...saved, ...read]
  }

  private async keepReadSystems(systemIds: readonly string[]): Promise<boolean> {
    const saved = await this.deps.repository.listSystems()
    const known = await this.systemsWithReadings()
    for (const id of new Set(systemIds)) {
      if (saved.some((system) => system.id === id)) continue
      const read = known.find((system) => system.id === id)
      if (!read) return false
      await this.deps.repository.saveSystem(read)
    }
    return true
  }

  private async packageMap() {
    return new Map((await this.deps.repository.listPackages()).map((item) => [item.positionId, item]))
  }

  reconcile(person: Person): Promise<ReconcilePlan> {
    return this.serial(person.id, async () => {
      const { repository } = this.deps
      const own = (await repository.listOwnPackages()).find((item) => item.personId === person.id)
      if (own && own.positionId !== person.positionId)
        await repository.dropLeftOwnPackage(person.id, person.positionId)
      const plan = planReconcile({
        person,
        packages: await this.packageMap(),
        own,
        grants: await repository.listGrants(person.id),
        openTasks: await repository.listTasks({ personId: person.id, status: 'open' }),
        kept: new Set(
          [
            ...keptPairs(await repository.listTasks({ personId: person.id, status: 'dismissed' }), [person]),
          ].map((pair) => pair.slice(person.id.length + 1)),
        ),
      })
      const at = this.now().toISOString()
      for (const id of plan.dismiss) {
        const task = await repository.getTask(id)
        if (task?.status === 'open') {
          await repository.saveTask({ ...task, status: 'dismissed', closedAt: at, closedBy: null })
        }
      }
      for (const draft of plan.open) {
        await repository.saveTask({
          ...draft,
          id: this.newId(),
          status: 'open',
          state: 'open',
          error: null,
          createdAt: at,
          closedAt: null,
          closedBy: null,
        })
      }
      if (!keepsAccessOf(person)) {
        const approval = await this.currentApproval(person)
        if (approval) await this.runRevocations(person, approval.approvedBy, false)
      }
      await this.settleApproval(person)
      return plan
    })
  }

  openTasksFor(personId: string): Promise<AccessTask[]> {
    return this.serial(personId, () => this.deps.repository.listTasks({ personId, status: 'open' }))
  }

  approveRevocations(personId: string, approvedBy: string): Promise<RevocationRun> {
    return this.serial(personId, async () => {
      const person = (await this.deps.people.listPeople()).find((item) => item.id === personId)
      if (!person) throw new AccessError('unknown_person')
      const approval = await this.deps.repository.saveRevocationApproval({
        personId,
        approvedBy,
        approvedAt: this.now().toISOString(),
      })
      const run = keepsAccessOf(person)
        ? { done: 0, failed: 0 }
        : await this.runRevocations(person, approval.approvedBy, true)
      await this.settleApproval(person)
      return run
    })
  }

  private async currentApproval(person: Person) {
    const approval = await this.deps.repository.getRevocationApproval(person.id)
    if (!approval) return undefined
    if (person.startDate && approval.approvedAt.slice(0, 10) < person.startDate) return undefined
    return approval
  }

  private async settleApproval(person: Person) {
    if (keepsAccessOf(person)) return
    if (this.deps.executorsReady && !this.deps.executorsReady()) return
    const open = await this.deps.repository.listTasks({ personId: person.id, status: 'open' })
    if (open.some((task) => task.action === 'revoke' && task.reason === 'offboarded')) return
    await this.deps.repository.deleteRevocationApproval(person.id)
  }

  private async openFoundRevokes(person: Person) {
    const finders = (this.deps.executors ?? []).filter((executor) => executor.findsAccount)
    if (finders.length === 0) return
    const { repository } = this.deps
    const known = new Set((await this.systemsWithReadings()).map((system) => system.id))
    const since = person.startDate ?? ''
    const tasks = await repository.listTasks({ personId: person.id })
    const covered = (systemId: string) =>
      tasks.some(
        (task) =>
          task.systemId === systemId &&
          task.action === 'revoke' &&
          task.reason === 'offboarded' &&
          (task.status === 'open' || task.createdAt.slice(0, 10) >= since),
      )
    const at = this.now().toISOString()
    for (const executor of finders) {
      if (!known.has(executor.systemId) || covered(executor.systemId)) continue
      await repository.saveTask({
        id: this.newId(),
        personId: person.id,
        systemId: executor.systemId,
        action: 'revoke',
        reason: 'offboarded',
        scope: null,
        fromPositionId: person.positionId,
        status: 'open',
        state: 'open',
        error: null,
        createdAt: at,
        closedAt: null,
        closedBy: null,
      })
    }
  }

  private async runRevocations(person: Person, approvedBy: string, retryFailed: boolean) {
    const run: RevocationRun = { done: 0, failed: 0 }
    await this.openFoundRevokes(person)
    const tasks = await this.deps.repository.listTasks({ personId: person.id, status: 'open' })
    for (const task of tasks) {
      if (task.action !== 'revoke' || task.reason !== 'offboarded') continue
      if (!this.executorFor(task.systemId)) continue
      if (task.state === 'running' || (task.state === 'error' && !retryFailed)) continue
      if (await this.held(person.id, task.systemId)) continue
      try {
        await this.close(approvedBy, task.id)
        run.done += 1
      } catch (error) {
        if (!(error instanceof AccessError) || error.code !== 'executor_failed') throw error
        run.failed += 1
      }
    }
    return run
  }

  async failedRevocations(personId: string): Promise<FailedRevocations> {
    const { repository, people } = this.deps
    const person = (await people.listPeople()).find((item) => item.id === personId)
    const names = new Map((await this.systemsWithReadings()).map((system) => [system.id, system.name]))
    const tasks = (await repository.listTasks({ personId, status: 'open' })).filter(failedInSystem)
    return {
      approved: person !== undefined && (await this.currentApproval(person)) !== undefined,
      failed: tasks.map((task) => ({
        systemId: task.systemId,
        name: names.get(task.systemId) ?? task.systemId,
        reason: task.error ?? genericFailure,
      })),
    }
  }

  retryFailedRevocations(personId: string, skip: readonly string[]): Promise<RevocationRetry> {
    return this.serial(personId, async () => {
      const { repository, people } = this.deps
      const run: RevocationRetry = { done: [], failed: [], byHand: [] }
      const person = (await people.listPeople()).find((item) => item.id === personId)
      if (!person || keepsAccessOf(person)) return run
      const approval = await this.currentApproval(person)
      if (!approval) return run
      for (const task of (await repository.listTasks({ personId, status: 'open' })).filter(failedInSystem)) {
        const { systemId } = task
        if (skip.includes(systemId) || !this.executorFor(systemId)) continue
        if (await this.held(personId, systemId)) continue
        try {
          await this.close(approval.approvedBy, task.id)
          run.done.push(systemId)
        } catch (error) {
          if (!(error instanceof AccessError) || error.code !== 'executor_failed') throw error
          run[error.byHand ? 'byHand' : 'failed'].push(systemId)
        }
      }
      return run
    })
  }

  async retryLimited(): Promise<RevocationRun> {
    const run: RevocationRun = { done: 0, failed: 0 }
    const { repository, people } = this.deps
    for (const { id, personId } of (await repository.listTasks({ status: 'open' })).filter(waitsForLimit)) {
      await this.serial(personId, async () => {
        const task = await repository.getTask(id)
        const person = (await people.listPeople()).find((item) => item.id === personId)
        if (!task || !waitsForLimit(task) || !person || keepsAccessOf(person)) return
        if (!this.executorFor(task.systemId) || (await this.held(personId, task.systemId))) return
        const approval = await repository.getRevocationApproval(personId)
        try {
          await this.close(approval?.approvedBy ?? null, id)
          run.done += 1
        } catch (error) {
          if (!(error instanceof AccessError) || error.code !== 'executor_failed') throw error
          run.failed += 1
        }
      })
    }
    return run
  }

  holdRevocations(hold: RevocationHold): void {
    this.held = hold
  }

  cutAccount(personId: string, systemId: string, closedBy: string): Promise<AccountCut> {
    return this.serial(personId, async () => {
      const executor = this.executorFor(systemId)
      if (!executor) return { outcome: 'by_hand', reason: null }
      const person = (await this.deps.people.listPeople()).find((item) => item.id === personId)
      if (!person) throw new AccessError('unknown_person')
      const at = this.now().toISOString()
      const current = (await this.deps.repository.listGrants(personId)).find(
        (grant) => grant.systemId === systemId && grant.status === 'active',
      )
      const grant: Grant = current ?? {
        id: this.newId(),
        personId,
        systemId,
        scope: null,
        source: 'manual',
        positionId: person.positionId,
        status: 'active',
        grantedAt: at,
        revokedAt: null,
        accountRef: null,
      }
      let outcome: 'removed' | 'absent'
      try {
        outcome = (await executor.revoke(person, grant, { leaving: true })).outcome
      } catch (error) {
        if (!(error instanceof ExecutorFailure)) return { outcome: 'failed', reason: genericFailure }
        if (byHandCodes.has(error.code)) return { outcome: 'by_hand', reason: error.message }
        return { outcome: 'failed', reason: error.message, code: error.code }
      }
      await this.closeCutTask(personId, systemId, closedBy)
      return { outcome }
    })
  }

  settleCut(personId: string, systemId: string, closedBy: string): Promise<void> {
    return this.serial(personId, () => this.closeCutTask(personId, systemId, closedBy))
  }

  private async closeCutTask(personId: string, systemId: string, closedBy: string): Promise<void> {
    const open = (await this.deps.repository.listTasks({ personId, status: 'open' })).find(
      (task) =>
        task.systemId === systemId &&
        task.action === 'revoke' &&
        task.reason === 'offboarded' &&
        task.state !== 'running',
    )
    if (open) await this.close(closedBy, open.id, true)
  }

  private executorFor(systemId: string): AccessExecutor | undefined {
    return this.deps.executors?.find((executor) => executor.systemId === systemId)
  }

  runArrivalGrants(personId: string): Promise<RevocationRun> {
    return this.serial(personId, async () => {
      const run: RevocationRun = { done: 0, failed: 0 }
      const tasks = await this.deps.repository.listTasks({ personId, status: 'open' })
      for (const task of tasks) {
        if (task.action !== 'grant' || task.reason !== 'joined' || task.state !== 'open') continue
        if (!this.executorFor(task.systemId)?.grant) continue
        try {
          await this.close(null, task.id)
          run.done += 1
        } catch (error) {
          if (!(error instanceof AccessError) || error.code !== 'executor_failed') throw error
          run.failed += 1
        }
      }
      return run
    })
  }

  async closeSignedUp(systemIds: readonly string[]): Promise<number> {
    const waiting = (await this.deps.repository.listTasks({ status: 'open' })).filter(
      (task) => task.action === 'grant' && task.state !== 'running' && systemIds.includes(task.systemId),
    )
    if (waiting.length === 0) return 0
    const live = this.liveReadings(await this.deps.people.listPeople()).live
    let closed = 0
    for (const task of waiting) {
      const reading = live.find((item) => item.id === task.systemId)
      if (!reading?.holders.has(task.personId)) continue
      await this.serial(task.personId, async () => {
        const current = await this.deps.repository.getTask(task.id)
        if (current?.status !== 'open') return
        await this.close(null, task.id, true)
        closed += 1
      })
    }
    return closed
  }

  async registerSystems(systems: readonly AccessSystem[]): Promise<number> {
    const saved = new Set((await this.deps.repository.listSystems()).map((system) => system.id))
    let added = 0
    for (const system of systems) {
      if (saved.has(system.id)) continue
      await this.deps.repository.saveSystem(system)
      saved.add(system.id)
      added += 1
    }
    return added
  }

  async reconcileAll(): Promise<number> {
    let opened = 0
    for (const person of await this.deps.people.listPeople()) {
      opened += (await this.reconcile(person)).open.length
    }
    return opened
  }

  async personAccess(personId: string): Promise<PersonAccess> {
    const { repository } = this.deps
    const [systems, grants, openTasks, dismissedTasks, everyone] = await Promise.all([
      repository.listSystems(),
      repository.listGrants(personId),
      repository.listTasks({ personId, status: 'open' }),
      repository.listTasks({ personId, status: 'dismissed' }),
      this.deps.people.listPeople(),
    ])
    const access = personAccessOf(personId, systems, grants, openTasks, this.liveReadings(everyone).live)
    const kept = keptPairs(dismissedTasks, everyone)
    const revoking = new Set(
      openTasks.filter((task) => task.action === 'revoke').map((task) => task.systemId),
    )
    return {
      ...access,
      granted: access.granted.filter(
        (item) => revoking.has(item.systemId) || !kept.has(`${personId}:${item.systemId}`),
      ),
    }
  }

  async board(viewer: Viewer): Promise<AccessBoard> {
    this.guard(viewer)
    const { repository, people } = this.deps
    const [everyone, positions, systems, packages, grants, openTasks, dismissedTasks] = await Promise.all([
      people.listPeople(),
      people.listPositions(),
      repository.listSystems(),
      repository.listPackages(),
      repository.listGrants(),
      repository.listTasks({ status: 'open' }),
      repository.listTasks({ status: 'dismissed' }),
    ])
    const statuses = new Map(asSeenBy(viewer, everyone).map((person) => [person.id, person.status]))
    const kept = keptPairs(dismissedTasks, everyone)
    const readings = this.liveReadings(everyone)
    const live = new Map(readings.live.map((reading) => [reading.id, reading]))
    const readSystems = readings.live
      .filter((reading) => !systems.some((system) => system.id === reading.id))
      .map((reading) => ({ id: reading.id, name: reading.name, icon: reading.icon }))
    const sortedSystems = [...systems, ...readSystems].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
    const today = this.now().toISOString().slice(0, 10)
    const holdsAny = (personId: string) => readings.live.some((reading) => reading.holders.has(personId))
    const rows = everyone
      .filter(
        (person) =>
          person.status !== 'offboarded' ||
          grants.some((grant) => grant.personId === person.id && grant.status === 'active') ||
          openTasks.some((task) => task.personId === person.id) ||
          holdsAny(person.id),
      )
      .map((person): AccessBoardRow => {
        const tasks = openTasks.filter((task) => task.personId === person.id)
        const cells: Record<string, CellState> = {}
        const taskIds: Record<string, string> = {}
        const taskStates: AccessBoardRow['taskStates'] = {}
        for (const system of sortedSystems) {
          const reading = live.get(system.id)
          const state = reading
            ? readCellState(person, reading, tasks)
            : cellState(person.id, system.id, grants, tasks)
          const keptHere =
            state === 'remove' &&
            kept.has(`${person.id}:${system.id}`) &&
            !tasks.some((item) => item.systemId === system.id && item.action === 'revoke')
          cells[system.id] = keptHere ? 'has' : state
          const task = tasks.find((item) => item.systemId === system.id)
          const shown = !reading || (task?.action === 'grant' ? state === 'add' : state === 'remove')
          if (task && shown) {
            taskIds[system.id] = task.id
            taskStates[system.id] = { state: task.state, error: task.error }
          }
        }
        return {
          id: person.id,
          name: person.preferredName ?? person.name,
          positionId: person.positionId,
          teamId: person.teamId,
          status: statuses.get(person.id) ?? person.status,
          note: noteFor(person, tasks, today),
          cells,
          tasks: taskIds,
          taskStates,
        }
      })
      .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'pt-BR'))
    const shownTask = new Set(rows.flatMap((row) => Object.values(row.tasks)))
    const revokes = openTasks.filter(
      (task) => task.action === 'revoke' && task.reason !== 'requested' && shownTask.has(task.id),
    )
    const accountLeftovers = rows.flatMap((row) =>
      readings.live
        .filter((reading) => row.cells[reading.id] === 'remove' && !row.tasks[reading.id])
        .map((reading) => ({
          personId: row.id,
          systemId: reading.id,
          held: [...(reading.heldAs?.get(row.id) ?? [])],
        })),
    )
    const leftoverPeople = new Map<string, AccessBoard['leftovers']['people'][number]>()
    for (const { personId } of accountLeftovers) {
      const person = everyone.find((item) => item.id === personId)
      if (!person || leftoverPeople.has(person.id) || keepsAccessOf(person)) continue
      leftoverPeople.set(person.id, {
        id: person.id,
        name: person.preferredName ?? person.name,
        reason: 'offboarded',
      })
    }
    for (const task of revokes) {
      const person = everyone.find((item) => item.id === task.personId)
      if (!person || leftoverPeople.has(person.id)) continue
      leftoverPeople.set(person.id, {
        id: person.id,
        name: person.preferredName ?? person.name,
        reason:
          task.reason === 'offboarded'
            ? 'offboarded'
            : task.reason === 'package_changed'
              ? 'package_changed'
              : 'position_changed',
      })
    }
    return {
      systems: sortedSystems,
      reading: readings.all.map(({ holders: _holders, heldAs: _heldAs, ...reading }) => reading),
      unregistered: await this.unregisteredAmong(everyone),
      positions: positions.map((position) => ({
        id: position.id,
        title: positionLabel(position),
        archived: !isSelectable(position),
      })),
      packages,
      people: rows,
      leftovers: {
        taskIds: revokes.map((task) => task.id),
        people: [...leftoverPeople.values()].sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
        accounts: accountLeftovers,
      },
      pendingGrants: rows.reduce(
        (sum, row) => sum + Object.values(row.cells).filter((cell) => cell === 'add').length,
        0,
      ),
    }
  }

  private async unregisteredAmong(everyone: readonly Person[]): Promise<UnregisteredPerson[]> {
    const accounts = this.deps.readings?.unregistered?.(everyone) ?? []
    if (accounts.length === 0) return []
    const outside = new Set((await this.deps.repository.listOutsiders()).map((item) => item.email))
    return accounts.map((account) => ({ ...account, outside: outside.has(account.email) }))
  }

  private async unregisteredAccount(email: string) {
    const everyone = await this.deps.people.listPeople()
    const account = this.deps.readings?.unregistered?.(everyone).find((item) => item.email === email)
    if (!account) throw new AccessError('not_found')
    return { account, everyone }
  }

  async register(viewer: Viewer, input: Registration): Promise<{ personId: string }> {
    this.guard(viewer)
    const { registry, people, repository, timeline } = this.deps
    if (!registry) throw new AccessError('not_found')
    const email = input.email.toLowerCase()
    return this.serial(`account:${email}`, async () => {
      const { everyone } = await this.unregisteredAccount(email)
      const [positions, teams] = await Promise.all([people.listPositions(), registry.listTeams()])
      if (!positions.some((position) => position.id === input.positionId && isSelectable(position)))
        throw new AccessError('unknown_position')
      if (input.seniorityId) {
        const chosen = (await registry.listSeniorities()).find((item) => item.id === input.seniorityId)
        if (!chosen || chosen.archived) throw new AccessError('unknown_seniority')
      }
      if (!teams.some((team) => team.id === input.teamId)) throw new AccessError('unknown_team')
      if (
        input.leaderId &&
        !everyone.some((person) => person.id === input.leaderId && person.status !== 'offboarded')
      )
        throw new AccessError('unknown_person')
      const person = await registry.upsertPerson({
        id: this.newId(),
        name: input.name,
        preferredName: null,
        workEmail: email,
        positionId: input.positionId,
        teamId: input.teamId,
        leaderId: input.leaderId,
        status: 'active',
        startDate: input.startDate,
        endDate: null,
        seniorityId: input.seniorityId ?? null,
      })
      await repository.deleteOutsider(email)
      await timeline.appendEvent({
        personId: person.id,
        type: 'hired',
        occurredAt: `${input.startDate}T12:00:00.000Z`,
        source: 'access',
        tier: 'general',
        summary: 'Entrou na empresa',
        ref: null,
      })
      return { personId: person.id }
    })
  }

  async setOutside(viewer: Viewer, address: string, outside: boolean): Promise<void> {
    this.guard(viewer)
    const email = address.toLowerCase()
    if (!outside) return this.deps.repository.deleteOutsider(email)
    await this.unregisteredAccount(email)
    await this.deps.repository.saveOutsider({
      email,
      markedBy: viewer.personId,
      markedAt: this.now().toISOString(),
    })
  }

  async completeTask(viewer: Viewer, taskId: string): Promise<AccessTask> {
    this.guard(viewer)
    const task = await this.deps.repository.getTask(taskId)
    if (!task) throw new AccessError('not_found')
    return this.serial(task.personId, () => this.close(viewer.personId, taskId))
  }

  private async close(closedBy: string | null, taskId: string, byHandOnly = false): Promise<AccessTask> {
    const { repository, timeline } = this.deps
    const task = await repository.getTask(taskId)
    if (!task) throw new AccessError('not_found')
    if (task.status !== 'open') throw new AccessError('not_open')
    const system = (await this.systemsWithReadings()).find((item) => item.id === task.systemId)
    if (!system) throw new AccessError('unknown_system')
    const person = (await this.deps.people.listPeople()).find((item) => item.id === task.personId)
    const at = this.now().toISOString()
    const grants = await repository.listGrants(task.personId)
    const current = grants.find((grant) => grant.systemId === task.systemId && grant.status === 'active')
    const available = this.executorFor(task.systemId)
    const byHand =
      byHandOnly ||
      (task.action === 'grant'
        ? !available?.grant
        : available?.removesWholeAccount === true && person !== undefined && keepsAccessOf(person))
    const executor = byHand ? undefined : available
    let accountRef = current?.accountRef ?? null
    let hadAccount = true
    if (executor) {
      if (!person) throw new AccessError('unknown_person')
      await repository.saveTask({ ...task, state: 'running', error: null })
      try {
        if (task.action === 'grant' && executor.grant) {
          const result = await executor.grant(person, { groups: task.scope ? [task.scope] : undefined })
          accountRef = result.accountRef
        } else {
          const result = await executor.revoke(person, current ?? this.grantOf(task, person.positionId, at))
          hadAccount = current !== undefined || result.outcome === 'removed' || !executor.findsAccount
        }
      } catch (error) {
        const limited = error instanceof ExecutorFailure && error.code === DAILY_LIMIT && isExitRevoke(task)
        const reason = limited
          ? limitReason
          : error instanceof ExecutorFailure
            ? error.message
            : genericFailure
        await repository.saveTask({ ...task, state: 'error', error: reason })
        const byHand = error instanceof ExecutorFailure && byHandCodes.has(error.code)
        throw new AccessError('executor_failed', reason, byHand)
      }
    }
    let grantId: string
    if (task.action === 'grant') {
      grantId = current?.id ?? this.newId()
      if (!current) {
        await repository.saveGrant({
          ...this.grantOf(task, person?.positionId ?? null, at),
          id: grantId,
          source: task.reason === 'requested' ? 'manual' : 'package',
          accountRef,
        })
      } else if (accountRef !== current.accountRef) {
        await repository.saveGrant({ ...current, accountRef })
      }
    } else {
      grantId = current?.id ?? task.id
      if (current) await repository.saveGrant({ ...current, status: 'revoked', revokedAt: at })
    }
    const closed: AccessTask = {
      ...task,
      status: 'done',
      state: 'done',
      error: null,
      closedAt: at,
      closedBy,
    }
    await repository.saveTask(closed)
    if (hadAccount)
      await timeline.appendEvent({
        id: task.id,
        personId: task.personId,
        type: task.action === 'grant' ? 'access_granted' : 'access_revoked',
        occurredAt: at,
        source: 'access',
        tier: 'general',
        summary: systemSummary(task.action, system.name),
        ref: `access:grant:${grantId}`,
      })
    if (person && task.action === 'revoke') await this.settleApproval(person)
    return closed
  }

  private grantOf(task: AccessTask, positionId: string | null, at: string): Grant {
    return {
      id: task.id,
      personId: task.personId,
      systemId: task.systemId,
      scope: task.scope,
      source: 'manual',
      positionId,
      status: 'active',
      grantedAt: at,
      revokedAt: null,
      accountRef: null,
    }
  }

  async completeLeftovers(viewer: Viewer, taskIds?: readonly string[]): Promise<number> {
    this.guard(viewer)
    const open = await this.deps.repository.listTasks({ status: 'open' })
    const chosen = open.filter(
      (task) =>
        task.action === 'revoke' && task.reason !== 'requested' && (!taskIds || taskIds.includes(task.id)),
    )
    let done = 0
    for (const task of chosen) {
      try {
        await this.serial(task.personId, () => this.close(viewer.personId, task.id))
        done += 1
      } catch (error) {
        if (!(error instanceof AccessError) || error.code !== 'executor_failed') throw error
      }
    }
    return done
  }

  async removeLeftovers(viewer: Viewer): Promise<LeftoverRemoval> {
    const board = await this.board(viewer)
    const readAt = new Map(board.reading.map((reading) => [reading.id, reading.readAt ?? '']))
    const run: LeftoverRemoval = { done: 0, byHand: 0, failed: 0 }
    const chosen = board.leftovers.accounts.filter((item) => item.held.some((held) => held.by === 'email'))
    for (const item of chosen) {
      const outcome = await this.serial(item.personId, () =>
        this.removeLeftover(viewer, item.personId, item.systemId, readAt.get(item.systemId) ?? ''),
      )
      if (outcome) run[outcome] += 1
    }
    return run
  }

  private async removeLeftover(
    viewer: Viewer,
    personId: string,
    systemId: string,
    readAt: string,
  ): Promise<keyof LeftoverRemoval | null> {
    const { repository } = this.deps
    try {
      const person = (await this.deps.people.listPeople()).find((entry) => entry.id === personId)
      if (!person || keepsAccessOf(person)) return null
      const tasks = await repository.listTasks({ personId })
      const revokes = tasks.filter((task) => task.systemId === systemId && task.action === 'revoke')
      if (revokes.some((task) => task.status === 'done' && (task.closedAt ?? '') > readAt)) return null
      if (!(await this.keepReadSystems([systemId]))) return 'failed'
      const existing = revokes.find((task) => task.status === 'open')
      const taskId = existing?.id ?? this.newId()
      if (!existing)
        await repository.saveTask({
          id: taskId,
          personId,
          systemId,
          action: 'revoke',
          reason: 'offboarded',
          scope: null,
          fromPositionId: person.positionId,
          status: 'open',
          state: 'open',
          error: null,
          createdAt: this.now().toISOString(),
          closedAt: null,
          closedBy: null,
        })
      if (!this.executorFor(systemId)) return 'byHand'
      await this.close(viewer.personId, taskId)
      return 'done'
    } catch (error) {
      console.error('leftover removal failed', { personId, systemId }, error)
      return 'failed'
    }
  }

  async dismissTask(viewer: Viewer, taskId: string): Promise<AccessTask> {
    this.guard(viewer)
    const task = await this.deps.repository.getTask(taskId)
    if (!task) throw new AccessError('not_found')
    if (task.status !== 'open') throw new AccessError('not_open')
    const owner = (await this.deps.people.listPeople()).find((item) => item.id === task.personId)
    const leaving = owner !== undefined && (!keepsAccessOf(owner) || Boolean(owner.endDate))
    const dismissed: AccessTask = {
      ...task,
      reason: dismissedReason(task, leaving),
      status: 'dismissed',
      closedAt: this.now().toISOString(),
      closedBy: viewer.personId,
    }
    await this.deps.repository.saveTask(dismissed)
    if (owner && task.action === 'revoke') await this.settleApproval(owner)
    return dismissed
  }

  async request(
    viewer: Viewer,
    input: { personId: string; systemId: string; action: AccessTask['action']; scope?: string | null },
  ): Promise<AccessTask> {
    this.guard(viewer)
    const { repository } = this.deps
    if (!(await this.keepReadSystems([input.systemId]))) throw new AccessError('unknown_system')
    if (!(await this.deps.people.listPeople()).some((person) => person.id === input.personId)) {
      throw new AccessError('unknown_person')
    }
    return this.serial(input.personId, async () => {
      const open = await repository.listTasks({ personId: input.personId, status: 'open' })
      const existing = open.find((task) => task.systemId === input.systemId)
      if (existing?.action === input.action) return existing
      const at = this.now().toISOString()
      if (existing)
        await repository.saveTask({
          ...existing,
          status: 'dismissed',
          closedAt: at,
          closedBy: null,
        })
      const task: AccessTask = {
        id: this.newId(),
        personId: input.personId,
        systemId: input.systemId,
        action: input.action,
        reason: 'requested',
        scope: input.scope ?? null,
        fromPositionId: null,
        status: 'open',
        state: 'open',
        error: null,
        createdAt: at,
        closedAt: null,
        closedBy: null,
      }
      await repository.saveTask(task)
      return task
    })
  }

  async saveSystem(viewer: Viewer, system: AccessSystem): Promise<AccessSystem> {
    this.guard(viewer)
    await this.deps.repository.saveSystem(system)
    return system
  }

  async positionItems(): Promise<Map<string, NamedItem[]>> {
    const named = await this.itemNamer()
    return new Map(
      (await this.deps.repository.listPackages()).map((item) => [item.positionId, named(item.items)]),
    )
  }

  async ownItems(): Promise<Map<string, { positionId: string; items: NamedItem[] }>> {
    const named = await this.itemNamer()
    return new Map(
      (await this.deps.repository.listOwnPackages()).map(({ personId, positionId, items }) => [
        personId,
        { positionId, items: named(items) },
      ]),
    )
  }

  private async itemNamer() {
    const names = new Map((await this.systemsWithReadings()).map((system) => [system.id, system.name]))
    return (items: readonly PackageItem[]): NamedItem[] =>
      items.map(({ systemId, scope }) => ({ systemId, name: names.get(systemId) ?? systemId, scope }))
  }

  async savePackage(
    viewer: Viewer,
    positionId: string,
    items: readonly PackageItem[],
  ): Promise<AccessPackage> {
    this.guard(viewer)
    if (!(await this.keepReadSystems(items.map((item) => item.systemId))))
      throw new AccessError('unknown_system')
    const unique = [...new Map(items.map((item) => [item.systemId, item])).values()]
    const saved: AccessPackage = { positionId, items: unique }
    const before = (await this.packageMap()).get(positionId)?.items ?? []
    await this.deps.repository.savePackage(saved)
    for (const own of await this.deps.repository.listOwnPackages())
      if (own.positionId === positionId)
        await this.deps.repository.saveOwnPackage({
          ...own,
          items: followPackageEdit(own.items, before, unique),
        })
    for (const person of await this.deps.people.listPeople()) {
      const holdsPackage = (await this.deps.repository.listGrants(person.id)).some(
        (grant) => grant.source === 'package' && grant.positionId === positionId,
      )
      if (person.positionId === positionId || holdsPackage) await this.reconcile(person)
    }
    return saved
  }
}

function rank(row: AccessBoardRow): number {
  const states = Object.values(row.cells)
  if (states.includes('remove')) return 0
  if (states.includes('add')) return 1
  return 2
}

function noteFor(person: Person, tasks: readonly AccessTask[], today: string): PersonNote | null {
  if (person.status === 'offboarded') return { kind: 'left', date: person.endDate }
  if (person.startDate && person.startDate > today) return { kind: 'joining', date: person.startDate }
  const moved = tasks.find((task) => task.reason === 'position_changed' && task.action === 'revoke')
  if (moved) return { kind: 'moved', fromPositionId: moved.fromPositionId, toPositionId: person.positionId }
  return null
}

function dismissedReason(task: AccessTask, leaving: boolean): AccessTask['reason'] {
  if (task.action !== 'revoke') return task.reason
  if (leaving) return 'offboarded'
  return task.reason === 'offboarded' ? 'requested' : task.reason
}

function keptPairs(dismissed: readonly AccessTask[], everyone: readonly Person[]): Set<string> {
  return new Set(
    dismissed
      .filter((task) => {
        if (task.action !== 'revoke' || task.closedBy === null || !task.closedAt) return false
        const person = everyone.find((item) => item.id === task.personId)
        return (
          person !== undefined &&
          task.reason === 'offboarded' &&
          task.closedAt.slice(0, 10) >= (person.startDate ?? '')
        )
      })
      .map((task) => `${task.personId}:${task.systemId}`),
  )
}
