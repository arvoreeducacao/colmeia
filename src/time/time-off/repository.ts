import type { TimeOff } from './rules.js'

export type TimeOffRepository = {
  save(timeOff: TimeOff): Promise<void>
  get(id: string): Promise<TimeOff | undefined>
  listForPeople(personIds: readonly string[]): Promise<TimeOff[]>
  listApprovedBetween(from: string, to: string): Promise<TimeOff[]>
  getTeamMinimum(teamId: string): Promise<number | null>
  setTeamMinimum(teamId: string, minimum: number | null): Promise<void>
  listHolidays(): Promise<string[]>
}

export class InMemoryTimeOffRepository implements TimeOffRepository {
  private readonly items = new Map<string, TimeOff>()
  private readonly minimums = new Map<string, number>()
  readonly holidays = new Set<string>()

  async save(timeOff: TimeOff): Promise<void> {
    this.items.set(timeOff.id, { ...timeOff })
  }

  async get(id: string): Promise<TimeOff | undefined> {
    const found = this.items.get(id)
    return found ? { ...found } : undefined
  }

  async listForPeople(personIds: readonly string[]): Promise<TimeOff[]> {
    const ids = new Set(personIds)
    return [...this.items.values()]
      .filter((item) => ids.has(item.personId))
      .map((item) => ({ ...item }))
      .sort((a, b) => a.startDate.localeCompare(b.startDate))
  }

  async listApprovedBetween(from: string, to: string): Promise<TimeOff[]> {
    return [...this.items.values()]
      .filter((item) => item.status === 'approved' && item.startDate <= to && item.endDate >= from)
      .map((item) => ({ ...item }))
      .sort((a, b) => a.startDate.localeCompare(b.startDate))
  }

  async getTeamMinimum(teamId: string): Promise<number | null> {
    return this.minimums.get(teamId) ?? null
  }

  async setTeamMinimum(teamId: string, minimum: number | null): Promise<void> {
    if (minimum === null) this.minimums.delete(teamId)
    else this.minimums.set(teamId, minimum)
  }

  async listHolidays(): Promise<string[]> {
    return [...this.holidays].sort()
  }
}
