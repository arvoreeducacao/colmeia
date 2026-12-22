import type { Campaign, EmailEvent, EmailSend, Outcome, OutcomeKind, SendingSettings } from './model.js'

export type TrackEmailRepository = {
  listCampaigns(): Promise<Campaign[]>
  findCampaign(id: string): Promise<Campaign | undefined>
  saveCampaign(campaign: Campaign): Promise<void>
  listSends(filter?: { campaignId?: string; personId?: string }): Promise<EmailSend[]>
  findSendByToken(token: string): Promise<EmailSend | undefined>
  saveSend(send: EmailSend): Promise<void>
  addSend(send: EmailSend): Promise<boolean>
  listOutcomes(sendIds?: readonly string[]): Promise<Outcome[]>
  addOutcome(outcome: Outcome): Promise<boolean>
  settings(): Promise<SendingSettings>
  saveSettings(settings: SendingSettings): Promise<void>
  addEvent(event: EmailEvent): Promise<void>
  listEvents(limit: number, trackId: string): Promise<EmailEvent[]>
}

export class InMemoryTrackEmailRepository implements TrackEmailRepository {
  private readonly campaigns = new Map<string, Campaign>()
  private readonly sends = new Map<string, EmailSend>()
  private readonly outcomes: Outcome[] = []
  private readonly events: EmailEvent[] = []
  private current: SendingSettings = { paused: false, review: false }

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

  async saveSend(send: EmailSend) {
    this.sends.set(send.id, { ...send })
  }

  async addSend(send: EmailSend) {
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

  async settings() {
    return { ...this.current }
  }

  async saveSettings(settings: SendingSettings) {
    this.current = { ...settings }
  }

  async addEvent(event: EmailEvent) {
    this.events.push({ ...event })
  }

  async listEvents(limit: number, trackId: string) {
    return this.events
      .filter((event) => event.trackId === null || event.trackId === trackId)
      .slice(-limit)
      .reverse()
      .map((event) => ({ ...event }))
  }
}
