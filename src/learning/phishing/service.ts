import { randomBytes } from 'node:crypto'
import type { Person, Viewer } from '../../core/types.js'
import type { LearningPeopleSource } from '../ports.js'
import { canManageLearning } from '../service.js'
import type { PhishingConfig } from './config.js'
import {
  type Campaign,
  type CampaignAudience,
  type Funnel,
  funnelOf,
  type OutcomeKind,
  type PhishingSend,
} from './model.js'
import { addDays, addMonths, type CampaignPlan, type PlanInput, planProblem, resolvePlan } from './plan.js'
import type { PhishingRepository } from './repository.js'
import {
  contentViolation,
  fromAddress,
  lookalikeDomain,
  renderScenario,
  type Scenario,
  type ScenarioClue,
  scenarioByKey,
  scenarios,
} from './scenarios.js'
import { momentWithin } from './schedule.js'
import { maskEmail, type SendProvider } from './send-provider.js'

export type PhishingErrorCode =
  'forbidden' | 'not_found' | 'invalid_state' | 'no_audience' | 'no_scenario' | 'invalid_plan'

export class PhishingError extends Error {
  constructor(readonly code: PhishingErrorCode) {
    super(code)
  }
}

export type ScenarioView = {
  key: string
  label: string
  difficulty: number
  fromAddress: string
  ready: boolean
}

export type CampaignView = Campaign & { funnel: Funnel; nextSendAt: string | null }

export type PhishingBoard = {
  sending: { enabled: boolean; provider: SendProvider['id']; testOnly: boolean }
  scenarios: ScenarioView[]
  campaigns: CampaignView[]
  teams: { id: string; name: string }[]
  positions: { id: string; title: string }[]
  securityTrained: number
}

export type CampaignInput = {
  name: string
  scenarioKeys: string[]
  audience: CampaignAudience
  plan?: PlanInput
}

export type Landing = {
  scenario: { label: string; clues: ScenarioClue[] } | null
  retrainUrl: string | null
  reported: boolean
}

export type TestResult = { to: string; delivered: boolean; dryRun: boolean }

const dayMs = 24 * 60 * 60 * 1000

function uniqueIds(ids: readonly string[]): string[] {
  return [...new Set(ids)]
}

function audienceOf(input: CampaignAudience): CampaignAudience {
  if (input.kind === 'teams') return { kind: 'teams', teamIds: uniqueIds(input.teamIds) }
  if (input.kind === 'positions') return { kind: 'positions', positionIds: uniqueIds(input.positionIds) }
  if (input.kind === 'people') return { kind: 'people', personIds: uniqueIds(input.personIds) }
  if (input.kind === 'security_trained') return { kind: 'security_trained' }
  return { kind: 'everyone' }
}

function audienceSize(audience: CampaignAudience): number | null {
  if (audience.kind === 'teams') return audience.teamIds.length
  if (audience.kind === 'positions') return audience.positionIds.length
  if (audience.kind === 'people') return audience.personIds.length
  return null
}

export class PhishingService {
  constructor(
    private readonly deps: {
      repository: PhishingRepository
      people: LearningPeopleSource
      provider: SendProvider
      config: PhishingConfig
      orgDomain: string
      securityTrackId: string
      now?: () => Date
      newId?: () => string
      newToken?: () => string
      random?: () => number
      completedTrack?: (trackId: string) => Promise<string[]>
    },
  ) {}

  private now() {
    return (this.deps.now ?? (() => new Date()))()
  }

  private newId() {
    return (this.deps.newId ?? (() => crypto.randomUUID()))()
  }

  private newToken() {
    return (this.deps.newToken ?? (() => randomBytes(24).toString('base64url')))()
  }

  private random() {
    return (this.deps.random ?? Math.random)()
  }

  private guard(viewer: Viewer) {
    if (!canManageLearning(viewer)) throw new PhishingError('forbidden')
  }

  isReady(scenario: Scenario): boolean {
    if (!this.deps.config.sendingEnabled) return true
    return this.deps.config.senderDomains.includes(lookalikeDomain(scenario, this.deps.orgDomain))
  }

  private allowed(email: string): boolean {
    const list = this.deps.config.allowlist
    return list.length === 0 || list.includes(email.toLowerCase())
  }

  private link(token: string) {
    return `${this.deps.config.publicUrl.replace(/\/$/, '')}/public/phishing/${encodeURIComponent(token)}`
  }

  private async reachable(): Promise<Person[]> {
    return (await this.deps.people.listPeople()).filter(
      (person) => person.status === 'active' && Boolean(person.workEmail) && this.allowed(person.workEmail),
    )
  }

  private async securityTrained(people: Person[]): Promise<Person[]> {
    const done = new Set((await this.deps.completedTrack?.(this.deps.securityTrackId)) ?? [])
    return people.filter((person) => done.has(person.id))
  }

  async board(viewer: Viewer): Promise<PhishingBoard> {
    this.guard(viewer)
    const campaigns = await this.deps.repository.listCampaigns()
    const views = await Promise.all(
      campaigns
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .map(async (campaign) => {
          const sends = await this.deps.repository.listSends({ campaignId: campaign.id })
          const outcomes = await this.deps.repository.listOutcomes(sends.map((send) => send.id))
          const next = sends
            .filter((send) => send.state === 'scheduled')
            .map((send) => send.scheduledFor)
            .sort()[0]
          return { ...campaign, funnel: funnelOf(sends, outcomes), nextSendAt: next ?? null }
        }),
    )
    return {
      sending: {
        enabled: this.deps.config.sendingEnabled,
        provider: this.deps.provider.id,
        testOnly: this.deps.config.allowlist.length > 0,
      },
      scenarios: scenarios.map((scenario) => ({
        key: scenario.key,
        label: scenario.label,
        difficulty: scenario.difficulty,
        fromAddress: fromAddress(scenario, this.deps.orgDomain),
        ready: this.isReady(scenario),
      })),
      campaigns: views,
      teams: (await (this.deps.people.listTeams?.() ?? Promise.resolve([])))
        .map((team) => ({ id: team.id, name: team.name }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
      positions: (await (this.deps.people.listPositions?.() ?? Promise.resolve([])))
        .map((position) => ({ id: position.id, title: position.title }))
        .sort((a, b) => a.title.localeCompare(b.title, 'pt-BR')),
      securityTrained: (await this.securityTrained(await this.reachable())).length,
    }
  }

  private validated(input: CampaignInput): Pick<Campaign, 'name' | 'scenarioKeys' | 'audience' | 'plan'> {
    const keys = [...new Set(input.scenarioKeys)]
    if (keys.length === 0 || keys.some((key) => !scenarioByKey(key))) throw new PhishingError('no_scenario')
    const audience = audienceOf(input.audience)
    if (audienceSize(audience) === 0) throw new PhishingError('no_audience')
    const plan = resolvePlan(input.plan)
    if (planProblem(plan)) throw new PhishingError('invalid_plan')
    return { name: input.name.trim(), scenarioKeys: keys, audience, plan }
  }

  async createCampaign(viewer: Viewer, input: CampaignInput): Promise<Campaign> {
    this.guard(viewer)
    const campaign: Campaign = {
      id: this.newId(),
      ...this.validated(input),
      status: 'draft',
      createdBy: viewer.personId,
      createdAt: this.now().toISOString(),
      startedBy: null,
      startedAt: null,
      round: 0,
      nextRoundAt: null,
    }
    await this.deps.repository.saveCampaign(campaign)
    return campaign
  }

  async updateCampaign(viewer: Viewer, id: string, input: CampaignInput): Promise<Campaign> {
    this.guard(viewer)
    const campaign = await this.campaign(id)
    if (campaign.status !== 'draft') throw new PhishingError('invalid_state')
    const updated: Campaign = { ...campaign, ...this.validated(input) }
    await this.deps.repository.saveCampaign(updated)
    return updated
  }

  private async campaign(id: string): Promise<Campaign> {
    const found = await this.deps.repository.findCampaign(id)
    if (!found) throw new PhishingError('not_found')
    return found
  }

  private async audience(campaign: Campaign): Promise<Person[]> {
    const people = await this.reachable()
    const audience = campaign.audience
    if (audience.kind === 'everyone') return people
    if (audience.kind === 'security_trained') return this.securityTrained(people)
    if (audience.kind === 'teams') {
      const wanted = new Set(audience.teamIds)
      return people.filter((person) => person.teamId !== null && wanted.has(person.teamId))
    }
    if (audience.kind === 'positions') {
      const wanted = new Set(audience.positionIds)
      return people.filter((person) => person.positionId !== null && wanted.has(person.positionId))
    }
    const wanted = new Set(audience.personIds)
    return people.filter((person) => wanted.has(person.id))
  }

  private async history(personId: string): Promise<{ key: string; at: number }[]> {
    const sends = await this.deps.repository.listSends({ personId })
    return sends
      .filter((send) => !send.test && send.state !== 'canceled')
      .map((send) => ({ key: send.scenarioKey, at: new Date(send.scheduledFor).getTime() }))
  }

  private pick(
    pool: Scenario[],
    used: { key: string; at: number }[],
    at: Date,
    plan: CampaignPlan,
  ): Scenario | undefined {
    const distance = (scenario: Scenario) =>
      Math.min(
        Number.POSITIVE_INFINITY,
        ...used.filter((item) => item.key === scenario.key).map((item) => Math.abs(item.at - at.getTime())),
      )
    const fresh = pool.filter((scenario) => distance(scenario) >= plan.repeatAfterDays * dayMs)
    if (fresh.length > 0) return fresh[Math.floor(this.random() * fresh.length) % fresh.length]
    return [...pool].sort((a, b) => distance(b) - distance(a))[0]
  }

  private async scheduleRound(campaign: Campaign, now: Date): Promise<number> {
    const pool = campaign.scenarioKeys
      .map((key) => scenarioByKey(key))
      .filter((scenario): scenario is Scenario => Boolean(scenario && this.isReady(scenario)))
    if (pool.length === 0) throw new PhishingError('no_scenario')
    const people = await this.audience(campaign)
    if (people.length === 0) throw new PhishingError('no_audience')
    const { plan } = campaign
    const random = () => this.random()
    let planned = 0
    for (const person of people) {
      const used = await this.history(person.id)
      let previous: Date | null = null
      for (let index = 0; index < plan.emailsPerPerson; index += 1) {
        const at: Date = previous
          ? momentWithin(addDays(previous, plan.gapDays), 3, plan, random, previous)
          : momentWithin(now, plan.windowDays, plan, random)
        const scenario = this.pick(pool, used, at, plan)
        if (!scenario) break
        used.push({ key: scenario.key, at: at.getTime() })
        previous = at
        await this.deps.repository.saveSend({
          id: this.newId(),
          campaignId: campaign.id,
          personId: person.id,
          scenarioKey: scenario.key,
          token: this.newToken(),
          scheduledFor: at.toISOString(),
          state: 'scheduled',
          sentAt: null,
          test: false,
        })
        planned += 1
      }
    }
    return planned
  }

  async startCampaign(viewer: Viewer, id: string): Promise<Campaign> {
    this.guard(viewer)
    const campaign = await this.campaign(id)
    if (campaign.status !== 'draft') throw new PhishingError('invalid_state')
    const now = this.now()
    await this.scheduleRound(campaign, now)
    const started: Campaign = {
      ...campaign,
      status: 'running',
      startedBy: viewer.personId,
      startedAt: now.toISOString(),
      round: 1,
      nextRoundAt:
        campaign.plan.everyMonths > 0 ? addMonths(now, campaign.plan.everyMonths).toISOString() : null,
    }
    await this.deps.repository.saveCampaign(started)
    return started
  }

  async pauseCampaign(viewer: Viewer, id: string): Promise<Campaign> {
    return this.move(viewer, id, 'running', 'paused')
  }

  async resumeCampaign(viewer: Viewer, id: string): Promise<Campaign> {
    return this.move(viewer, id, 'paused', 'running')
  }

  private async move(viewer: Viewer, id: string, from: Campaign['status'], to: Campaign['status']) {
    this.guard(viewer)
    const campaign = await this.campaign(id)
    if (campaign.status !== from) throw new PhishingError('invalid_state')
    const moved = { ...campaign, status: to }
    await this.deps.repository.saveCampaign(moved)
    return moved
  }

  async finishCampaign(viewer: Viewer, id: string): Promise<Campaign> {
    this.guard(viewer)
    const campaign = await this.campaign(id)
    if (campaign.status === 'finished') throw new PhishingError('invalid_state')
    for (const send of await this.deps.repository.listSends({ campaignId: id })) {
      if (send.state === 'scheduled') await this.deps.repository.saveSend({ ...send, state: 'canceled' })
    }
    const finished = { ...campaign, status: 'finished' as const, nextRoundAt: null }
    await this.deps.repository.saveCampaign(finished)
    return finished
  }

  private async deliver(
    send: PhishingSend,
    person: Person,
  ): Promise<{ delivered: boolean; dryRun: boolean }> {
    const scenario = scenarioByKey(send.scenarioKey)
    if (!scenario) throw new PhishingError('no_scenario')
    const email = renderScenario(scenario, {
      personName: person.preferredName ?? person.name,
      orgDomain: this.deps.orgDomain,
      link: this.link(send.token),
      seed: send.token,
    })
    if (contentViolation(`${email.subject} ${email.text}`)) throw new PhishingError('no_scenario')
    const provider = this.deps.config.sendingEnabled ? this.deps.provider : null
    if (!provider) return { delivered: false, dryRun: true }
    return provider.send({ ...email, to: person.workEmail })
  }

  async sendTest(viewer: Viewer, scenarioKey: string): Promise<TestResult> {
    this.guard(viewer)
    const scenario = scenarioByKey(scenarioKey)
    if (!scenario || !this.isReady(scenario)) throw new PhishingError('no_scenario')
    const person = (await this.deps.people.listPeople()).find((item) => item.id === viewer.personId)
    if (!person?.workEmail) throw new PhishingError('no_audience')
    const now = this.now().toISOString()
    const send: PhishingSend = {
      id: this.newId(),
      campaignId: null,
      personId: person.id,
      scenarioKey,
      token: this.newToken(),
      scheduledFor: now,
      state: 'sent',
      sentAt: now,
      test: true,
    }
    await this.deps.repository.saveSend(send)
    try {
      const result = await this.deliver(send, person)
      return { to: maskEmail(person.workEmail), ...result }
    } catch (error) {
      await this.deps.repository.saveSend({ ...send, state: 'failed' })
      throw error
    }
  }

  async dispatchDue(): Promise<{ sent: number; failed: number }> {
    const now = this.now()
    const campaigns = new Map(
      (await this.deps.repository.listCampaigns())
        .filter((campaign) => campaign.status === 'running' && campaign.startedBy)
        .map((campaign) => [campaign.id, campaign]),
    )
    const people = new Map((await this.deps.people.listPeople()).map((person) => [person.id, person]))
    let sent = 0
    let failed = 0
    for (const found of campaigns.values()) {
      const campaign = await this.nextRound(found, now)
      const sends = await this.deps.repository.listSends({ campaignId: campaign.id })
      for (const send of sends) {
        if (send.state !== 'scheduled' || new Date(send.scheduledFor).getTime() > now.getTime()) continue
        const person = people.get(send.personId)
        if (person?.status !== 'active' || !person.workEmail || !this.allowed(person.workEmail)) {
          await this.deps.repository.saveSend({ ...send, state: 'canceled' })
          continue
        }
        await this.deps.repository.saveSend({ ...send, state: 'sent', sentAt: now.toISOString() })
        try {
          await this.deliver(send, person)
          sent += 1
        } catch {
          await this.deps.repository.saveSend({ ...send, state: 'failed', sentAt: null })
          failed += 1
        }
      }
      const left = (await this.deps.repository.listSends({ campaignId: campaign.id })).some(
        (send) => send.state === 'scheduled',
      )
      if (!left && !campaign.nextRoundAt)
        await this.deps.repository.saveCampaign({ ...campaign, status: 'finished' })
    }
    return { sent, failed }
  }

  private async nextRound(campaign: Campaign, now: Date): Promise<Campaign> {
    if (!campaign.nextRoundAt || new Date(campaign.nextRoundAt).getTime() > now.getTime()) return campaign
    let nextRoundAt = new Date(campaign.nextRoundAt)
    while (nextRoundAt.getTime() <= now.getTime())
      nextRoundAt = addMonths(nextRoundAt, campaign.plan.everyMonths)
    const scheduled = await this.scheduleRound(campaign, now).catch((error: unknown) => {
      if (error instanceof PhishingError) return 0
      throw error
    })
    const next: Campaign = {
      ...campaign,
      round: scheduled > 0 ? campaign.round + 1 : campaign.round,
      nextRoundAt: nextRoundAt.toISOString(),
    }
    await this.deps.repository.saveCampaign(next)
    return next
  }

  private retrainUrl(scenario: Scenario | undefined): string | null {
    if (!scenario) return null
    const base = this.deps.config.appUrl.replace(/\/$/, '')
    return `${base}/me/tracks/${encodeURIComponent(this.deps.securityTrackId)}/lessons/${encodeURIComponent(scenario.retrainLessonId)}`
  }

  private async record(token: string, kind: OutcomeKind): Promise<PhishingSend | undefined> {
    const send = await this.deps.repository.findSendByToken(token)
    if (!send || send.state === 'canceled') return undefined
    await this.deps.repository.addOutcome({ sendId: send.id, kind, at: this.now().toISOString() })
    return send
  }

  async landing(token: string): Promise<Landing | undefined> {
    const send = await this.record(token, 'clicked')
    if (!send) return undefined
    const scenario = scenarioByKey(send.scenarioKey)
    const outcomes = await this.deps.repository.listOutcomes([send.id])
    return {
      scenario: scenario ? { label: scenario.label, clues: scenario.clues } : null,
      retrainUrl: this.retrainUrl(scenario),
      reported: outcomes.some((item) => item.kind === 'reported'),
    }
  }

  async report(token: string): Promise<boolean> {
    return Boolean(await this.record(token, 'reported'))
  }

  async submit(token: string): Promise<string | null | undefined> {
    const send = await this.record(token, 'submitted')
    if (!send) return undefined
    return this.retrainUrl(scenarioByKey(send.scenarioKey))
  }
}
