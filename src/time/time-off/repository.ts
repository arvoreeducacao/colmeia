import type { AccrualPeriod, TimeOff } from './rules.js'

export type SentTimeOff = { timeOff: TimeOff; sentAt: string; sentBy: string | null }

export type TimeOffRepository = {
  save(timeOff: TimeOff): Promise<void>
  get(id: string): Promise<TimeOff | undefined>
  listForPeople(personIds: readonly string[]): Promise<TimeOff[]>
  listApprovedBetween(from: string, to: string): Promise<TimeOff[]>
  getTeamMinimum(teamId: string): Promise<number | null>
  setTeamMinimum(teamId: string, minimum: number | null): Promise<void>
  listHolidays(): Promise<string[]>
  listAccrualPeriods(personIds: readonly string[]): Promise<AccrualPeriod[]>
  listContractTypes(personIds: readonly string[]): Promise<Map<string, string | null>>
  listUnsentToPayroll(): Promise<TimeOff[]>
  markSentToPayroll(ids: readonly string[], by: string, at: string): Promise<number>
  listSentToPayroll(since: string): Promise<SentTimeOff[]>
}

export class InMemoryTimeOffRepository implements TimeOffRepository {
  private readonly items = new Map<string, TimeOff>()
  private readonly minimums = new Map<string, number>()
  readonly sent = new Map<string, { at: string; by: string }>()
  readonly holidays = new Set<string>()
  readonly accruals: AccrualPeriod[] = []
  readonly contractTypes = new Map<string, string | null>()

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

  async listAccrualPeriods(personIds: readonly string[]): Promise<AccrualPeriod[]> {
    const ids = new Set(personIds)
    return this.accruals
      .filter((accrual) => ids.has(accrual.personId))
      .map((accrual) => ({ ...accrual }))
      .sort((a, b) => a.startDate.localeCompare(b.startDate))
  }

  async listContractTypes(personIds: readonly string[]): Promise<Map<string, string | null>> {
    return new Map(
      personIds.flatMap((id) =>
        this.contractTypes.has(id) ? [[id, this.contractTypes.get(id) ?? null]] : [],
      ),
    )
  }

  async listUnsentToPayroll(): Promise<TimeOff[]> {
    return [...this.items.values()]
      .filter((item) => item.status === 'approved' && !this.sent.has(item.id))
      .map((item) => ({ ...item }))
      .sort((a, b) => a.startDate.localeCompare(b.startDate))
  }

  async markSentToPayroll(ids: readonly string[], by: string, at: string): Promise<number> {
    let count = 0
    for (const id of new Set(ids)) {
      if (this.items.get(id)?.status !== 'approved' || this.sent.has(id)) continue
      this.sent.set(id, { at, by })
      count += 1
    }
    return count
  }

  async listSentToPayroll(since: string): Promise<SentTimeOff[]> {
    return [...this.sent]
      .flatMap(([id, { at, by }]) => {
        const timeOff = this.items.get(id)
        return timeOff && at >= since ? [{ timeOff: { ...timeOff }, sentAt: at, sentBy: by }] : []
      })
      .sort(
        (a, b) => b.sentAt.localeCompare(a.sentAt) || a.timeOff.startDate.localeCompare(b.timeOff.startDate),
      )
  }
}
