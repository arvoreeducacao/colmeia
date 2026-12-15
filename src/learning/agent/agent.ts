import type { ModelGateway } from '../../agents/gateway.js'
import type { Viewer } from '../../core/types.js'
import type { LearningPeopleSource } from '../ports.js'
import { writeReply } from './reply.js'
import { analyzeText, classify, type SignalKind, type Verdict } from './rules.js'

export type SecurityAgentAnswer = {
  verdict: Verdict
  signals: SignalKind[]
  compromised: boolean
  reply: string | null
  reportEmail: string | null
  technical: { domains: string[]; urls: number } | null
}

export class SecurityAgentError extends Error {
  constructor(readonly code: 'rate_limited') {
    super(code)
  }
}

export type SecurityAgentDeps = {
  people: LearningPeopleSource
  gateway?: ModelGateway
  orgDomain: string
  reportEmail: string | null
  techEmails: readonly string[]
  limit?: { max: number; windowMs: number }
  now?: () => Date
}

export class SecurityAgent {
  private readonly asked = new Map<string, number[]>()

  constructor(private readonly deps: SecurityAgentDeps) {}

  private take(personId: string) {
    const { max, windowMs } = this.deps.limit ?? { max: 20, windowMs: 60_000 }
    const now = (this.deps.now ?? (() => new Date()))().getTime()
    const recent = (this.asked.get(personId) ?? []).filter((at) => now - at < windowMs)
    if (recent.length >= max) {
      this.asked.set(personId, recent)
      throw new SecurityAgentError('rate_limited')
    }
    this.asked.set(personId, [...recent, now])
  }

  private async isTech(viewer: Viewer): Promise<boolean> {
    if (this.deps.techEmails.length === 0) return false
    const allowed = new Set(this.deps.techEmails.map((email) => email.trim().toLowerCase()))
    const person = (await this.deps.people.listPeople()).find((item) => item.id === viewer.personId)
    return Boolean(person?.workEmail && allowed.has(person.workEmail.toLowerCase()))
  }

  async answer(viewer: Viewer, text: string): Promise<SecurityAgentAnswer> {
    this.take(viewer.personId)
    const analysis = analyzeText(text, this.deps.orgDomain)
    const verdict = classify(analysis)
    const reply = this.deps.gateway
      ? await writeReply(this.deps.gateway, {
          text,
          verdict,
          signals: analysis.signals,
          compromised: analysis.compromised,
          reportEmail: this.deps.reportEmail,
        })
      : null
    return {
      verdict,
      signals: analysis.signals,
      compromised: analysis.compromised,
      reply,
      reportEmail: this.deps.reportEmail,
      technical: (await this.isTech(viewer))
        ? { domains: analysis.domains, urls: analysis.urls.length }
        : null,
    }
  }
}
