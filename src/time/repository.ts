import type { Reader } from '../security/audit.js'
import type { Punch } from './clock.js'

export type Leave = {
  id: string
  personId: string
  startDate: string
  endDate: string | null
  reason: string | null
  source: string
  externalId: string
}

export type StoredLeave = Omit<Leave, 'reason'>

export type TimeClockRepository = {
  savePunches(punches: readonly Punch[]): Promise<void>
  removePunches(source: string, externalIds: readonly string[]): Promise<number>
  listPunches(reader: Reader, personId: string, fromInstant: string, toInstant: string): Promise<Punch[]>
  saveLeave(leave: Leave): Promise<void>
  listLeaves(personId: string): Promise<StoredLeave[]>
  getCursor(name: string): Promise<string | undefined>
  setCursor(name: string, value: string): Promise<void>
}

export class InMemoryTimeClockRepository implements TimeClockRepository {
  private readonly punches = new Map<string, Punch>()
  private readonly leaves = new Map<string, StoredLeave>()
  private readonly cursors = new Map<string, string>()

  async savePunches(punches: readonly Punch[]): Promise<void> {
    for (const punch of punches) this.punches.set(`${punch.source}:${punch.externalId}`, punch)
  }

  async removePunches(source: string, externalIds: readonly string[]): Promise<number> {
    let removed = 0
    for (const externalId of externalIds) if (this.punches.delete(`${source}:${externalId}`)) removed++
    return removed
  }

  async listPunches(
    _reader: Reader,
    personId: string,
    fromInstant: string,
    toInstant: string,
  ): Promise<Punch[]> {
    const from = Date.parse(fromInstant)
    const to = Date.parse(toInstant)
    return [...this.punches.values()]
      .filter((punch) => {
        const at = Date.parse(punch.at)
        return punch.personId === personId && at >= from && at <= to
      })
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  }

  async saveLeave({ reason: _reason, ...leave }: Leave): Promise<void> {
    this.leaves.set(`${leave.source}:${leave.externalId}`, leave)
  }

  async listLeaves(personId: string): Promise<StoredLeave[]> {
    return [...this.leaves.values()]
      .filter((leave) => leave.personId === personId)
      .map((leave) => ({ ...leave }))
      .sort((a, b) => a.startDate.localeCompare(b.startDate))
  }

  async getCursor(name: string): Promise<string | undefined> {
    return this.cursors.get(name)
  }

  async setCursor(name: string, value: string): Promise<void> {
    this.cursors.set(name, value)
  }
}
