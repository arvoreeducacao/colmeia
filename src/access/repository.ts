import type { AccessPackage, AccessSystem, AccessTask, Grant } from './model.js'

export type AccessRepository = {
  listSystems(): Promise<AccessSystem[]>
  saveSystem(system: AccessSystem): Promise<void>
  listPackages(): Promise<AccessPackage[]>
  savePackage(item: AccessPackage): Promise<void>
  listGrants(personId?: string): Promise<Grant[]>
  saveGrant(grant: Grant): Promise<void>
  listTasks(filter?: { personId?: string; status?: AccessTask['status'] }): Promise<AccessTask[]>
  getTask(id: string): Promise<AccessTask | undefined>
  saveTask(task: AccessTask): Promise<void>
}

export class InMemoryAccessRepository implements AccessRepository {
  private readonly systems = new Map<string, AccessSystem>()
  private readonly packages = new Map<string, AccessPackage>()
  private readonly grants = new Map<string, Grant>()
  private readonly tasks = new Map<string, AccessTask>()

  async listSystems() {
    return [...this.systems.values()]
  }

  async saveSystem(system: AccessSystem) {
    this.systems.set(system.id, { ...system })
  }

  async listPackages() {
    return [...this.packages.values()].map((item) => ({ ...item, items: [...item.items] }))
  }

  async savePackage(item: AccessPackage) {
    this.packages.set(item.positionId, { ...item, items: [...item.items] })
  }

  async listGrants(personId?: string) {
    return [...this.grants.values()].filter((grant) => !personId || grant.personId === personId)
  }

  async saveGrant(grant: Grant) {
    this.grants.set(grant.id, { ...grant })
  }

  async listTasks(filter: { personId?: string; status?: AccessTask['status'] } = {}) {
    return [...this.tasks.values()].filter(
      (task) =>
        (!filter.personId || task.personId === filter.personId) &&
        (!filter.status || task.status === filter.status),
    )
  }

  async getTask(id: string) {
    const task = this.tasks.get(id)
    return task ? { ...task } : undefined
  }

  async saveTask(task: AccessTask) {
    this.tasks.set(task.id, { ...task })
  }
}
