import type {
  AccessPackage,
  AccessSystem,
  AccessTask,
  Grant,
  Outsider,
  OwnPackage,
  RevocationApproval,
} from './model.js'

export type AccessRepository = {
  listSystems(): Promise<AccessSystem[]>
  saveSystem(system: AccessSystem): Promise<void>
  listPackages(): Promise<AccessPackage[]>
  savePackage(item: AccessPackage): Promise<void>
  listOwnPackages(): Promise<OwnPackage[]>
  saveOwnPackage(own: OwnPackage): Promise<void>
  dropLeftOwnPackage(personId: string, positionId: string | null): Promise<void>
  listGrants(personId?: string): Promise<Grant[]>
  saveGrant(grant: Grant): Promise<void>
  listTasks(filter?: { personId?: string; status?: AccessTask['status'] }): Promise<AccessTask[]>
  getTask(id: string): Promise<AccessTask | undefined>
  saveTask(task: AccessTask): Promise<void>
  getRevocationApproval(personId: string): Promise<RevocationApproval | undefined>
  saveRevocationApproval(approval: RevocationApproval): Promise<RevocationApproval>
  deleteRevocationApproval(personId: string): Promise<void>
  listOutsiders(): Promise<Outsider[]>
  saveOutsider(outsider: Outsider): Promise<void>
  deleteOutsider(email: string): Promise<void>
}

export class InMemoryAccessRepository implements AccessRepository {
  private readonly systems = new Map<string, AccessSystem>()
  private readonly packages = new Map<string, AccessPackage>()
  private readonly own = new Map<string, OwnPackage>()
  private readonly grants = new Map<string, Grant>()
  private readonly tasks = new Map<string, AccessTask>()
  private readonly approvals = new Map<string, RevocationApproval>()
  private readonly outsiders = new Map<string, Outsider>()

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

  async listOwnPackages() {
    return [...this.own.values()].map((item) => ({ ...item, items: [...item.items] }))
  }

  async saveOwnPackage(own: OwnPackage) {
    this.own.set(own.personId, { ...own, items: [...own.items] })
  }

  async dropLeftOwnPackage(personId: string, positionId: string | null) {
    if (this.own.get(personId)?.positionId !== positionId) this.own.delete(personId)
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

  async getRevocationApproval(personId: string) {
    const approval = this.approvals.get(personId)
    return approval ? { ...approval } : undefined
  }

  async saveRevocationApproval(approval: RevocationApproval) {
    this.approvals.set(approval.personId, { ...approval })
    return { ...approval }
  }

  async deleteRevocationApproval(personId: string) {
    this.approvals.delete(personId)
  }

  async listOutsiders() {
    return [...this.outsiders.values()]
  }

  async saveOutsider(outsider: Outsider) {
    this.outsiders.set(outsider.email, { ...outsider })
  }

  async deleteOutsider(email: string) {
    this.outsiders.delete(email)
  }
}
