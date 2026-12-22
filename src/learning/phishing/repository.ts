import type { BaitEvent, BaitSettings, Campaign, Outcome, OutcomeKind, PhishingSend } from './model.js'

export type PhishingRepository = {
  listCampaigns(): Promise<Campaign[]>
  findCampaign(id: string): Promise<Campaign | undefined>
  saveCampaign(campaign: Campaign): Promise<void>
  listSends(filter?: { campaignId?: string; personId?: string }): Promise<PhishingSend[]>
  findSendByToken(token: string): Promise<PhishingSend | undefined>
  saveSend(send: PhishingSend): Promise<void>
  addSend(send: PhishingSend): Promise<boolean>
  listOutcomes(sendIds?: readonly string[]): Promise<Outcome[]>
  addOutcome(outcome: Outcome): Promise<boolean>
  findSend(id: string): Promise<PhishingSend | undefined>
  settings(): Promise<BaitSettings>
  saveSettings(settings: BaitSettings): Promise<void>
  addEvent(event: BaitEvent): Promise<void>
  listEvents(limit: number): Promise<BaitEvent[]>
}

export class InMemoryPhishingRepository implements PhishingRepository {
  private readonly campaigns = new Map<string, Campaign>()
  private readonly sends = new Map<string, PhishingSend>()
  private readonly outcomes: Outcome[] = []
  private readonly events: BaitEvent[] = []
  private current: BaitSettings = { paused: false, review: false }

  async listCampaigns() {
    return [...this.campaigns.values()].map((item) => structuredClone(item))
  }

  async findCampaign(id: string) {
    const found = this.campaigns.get(id)
    return found ? structuredClone(found) : undefined
  }

  async saveCampaign(campaign: Campaign) {
    this.campaigns.set(campaign.id, structuredClone(campaign))
  }

  async listSends(filter: { campaignId?: string; personId?: string } = {}) {
    return [...this.sends.values()]
      .filter((send) => filter.campaignId === undefined || send.campaignId === filter.campaignId)
      .filter((send) => filter.personId === undefined || send.personId === filter.personId)
      .map((send) => ({ ...send }))
  }

  async findSendByToken(token: string) {
    const found = [...this.sends.values()].find((send) => send.token === token)
    return found ? { ...found } : undefined
  }

  async saveSend(send: PhishingSend) {
    this.sends.set(send.id, { ...send })
  }

  async addSend(send: PhishingSend) {
    const taken = [...this.sends.values()].some(
      (item) =>
        item.id === send.id ||
        (send.stepId !== null &&
          item.campaignId === send.campaignId &&
          item.round === send.round &&
          item.stepId === send.stepId &&
          item.personId === send.personId),
    )
    if (taken) return false
    this.sends.set(send.id, { ...send })
    return true
  }

  async listOutcomes(sendIds?: readonly string[]) {
    const wanted = sendIds ? new Set(sendIds) : undefined
    return this.outcomes.filter((item) => !wanted || wanted.has(item.sendId)).map((item) => ({ ...item }))
  }

  async addOutcome(outcome: Outcome) {
    const exists = (kind: OutcomeKind) =>
      this.outcomes.some((item) => item.sendId === outcome.sendId && item.kind === kind)
    if (exists(outcome.kind)) return false
    this.outcomes.push({ ...outcome })
    return true
  }

  async findSend(id: string) {
    const found = this.sends.get(id)
    return found ? { ...found } : undefined
  }

  async settings() {
    return { ...this.current }
  }

  async saveSettings(settings: BaitSettings) {
    this.current = { ...settings }
  }

  async addEvent(event: BaitEvent) {
    this.events.push({ ...event })
  }

  async listEvents(limit: number) {
    return this.events
      .slice(-limit)
      .reverse()
      .map((event) => ({ ...event }))
  }
}
