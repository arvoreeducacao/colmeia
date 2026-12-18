import type { Reader } from '../../security/audit.js'
import type { Punch } from '../clock.js'
import {
  type Adjustment,
  type ClockSettings,
  defaultClockSettings,
  type MonthClosing,
  type OwnPunch,
  type OwnPunchInput,
  type PersonRule,
  type StoredAdjustment,
} from './types.js'

export type PersonContract = { personId: string; contractType: string | null; employer: string | null }

export type OwnClockRepository = {
  getSettings(): Promise<ClockSettings>
  saveSettings(settings: ClockSettings): Promise<void>
  listRules(): Promise<PersonRule[]>
  saveRule(rule: PersonRule): Promise<void>
  listContracts(): Promise<PersonContract[]>
  recordPunch(punch: OwnPunchInput): Promise<OwnPunch>
  saveAdjustment(adjustment: Adjustment): Promise<void>
  updateAdjustment(adjustment: StoredAdjustment): Promise<void>
  getAdjustment(reader: Reader, id: string): Promise<Adjustment | undefined>
  listAdjustments(reader: Reader, filter: AdjustmentFilter): Promise<Adjustment[]>
  getClosing(month: string): Promise<MonthClosing | undefined>
  saveClosing(closing: MonthClosing): Promise<void>
}

export type AdjustmentFilter = {
  personIds?: readonly string[]
  status?: Adjustment['status']
  from?: string
  to?: string
}

export const matchesAdjustment = (adjustment: StoredAdjustment, filter: AdjustmentFilter) =>
  (!filter.personIds || filter.personIds.includes(adjustment.personId)) &&
  (!filter.status || adjustment.status === filter.status) &&
  (!filter.from || adjustment.date >= filter.from) &&
  (!filter.to || adjustment.date <= filter.to)

export type PunchSink = { savePunches(punches: readonly Punch[]): Promise<void> }

export class InMemoryOwnClockRepository implements OwnClockRepository {
  private settings: ClockSettings = structuredClone(defaultClockSettings)
  private readonly rules = new Map<string, PersonRule>()
  private readonly adjustments = new Map<string, Adjustment>()
  private readonly closings = new Map<string, MonthClosing>()
  private lastRecordNumber = 0
  readonly contracts: PersonContract[] = []

  constructor(private readonly punches: PunchSink) {}

  async getSettings(): Promise<ClockSettings> {
    return structuredClone(this.settings)
  }

  async saveSettings(settings: ClockSettings): Promise<void> {
    this.settings = structuredClone(settings)
  }

  async listRules(): Promise<PersonRule[]> {
    return [...this.rules.values()].map((rule) => structuredClone(rule))
  }

  async saveRule(rule: PersonRule): Promise<void> {
    if (rule.punches === null && rule.weekdayMinutes === null) this.rules.delete(rule.personId)
    else this.rules.set(rule.personId, structuredClone(rule))
  }

  async listContracts(): Promise<PersonContract[]> {
    return this.contracts.map((contract) => ({ ...contract }))
  }

  async recordPunch(input: OwnPunchInput): Promise<OwnPunch> {
    this.lastRecordNumber += 1
    const recordNumber = this.lastRecordNumber
    await this.punches.savePunches([
      {
        id: input.id,
        personId: input.personId,
        at: input.at,
        source: 'colmeia',
        externalId: String(recordNumber),
        recordNumber,
        channel: input.channel,
      },
    ])
    return { ...input, recordNumber }
  }

  async saveAdjustment(adjustment: Adjustment): Promise<void> {
    this.adjustments.set(adjustment.id, { ...adjustment })
  }

  async updateAdjustment(adjustment: StoredAdjustment): Promise<void> {
    const current = this.adjustments.get(adjustment.id)
    if (!current) throw new Error(`unknown adjustment ${adjustment.id}`)
    this.adjustments.set(adjustment.id, { ...current, ...adjustment })
  }

  async getAdjustment(_reader: Reader, id: string): Promise<Adjustment | undefined> {
    const found = this.adjustments.get(id)
    return found ? { ...found } : undefined
  }

  async listAdjustments(_reader: Reader, filter: AdjustmentFilter): Promise<Adjustment[]> {
    return [...this.adjustments.values()]
      .filter((adjustment) => matchesAdjustment(adjustment, filter))
      .map((adjustment) => ({ ...adjustment }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.requestedAt.localeCompare(b.requestedAt))
  }

  async getClosing(month: string): Promise<MonthClosing | undefined> {
    const found = this.closings.get(month)
    return found ? { ...found } : undefined
  }

  async saveClosing(closing: MonthClosing): Promise<void> {
    this.closings.set(closing.month, { ...closing })
  }
}
