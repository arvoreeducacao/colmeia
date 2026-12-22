import { randomBytes } from 'node:crypto'
import { isSelectable, positionLabel } from '../../core/positions.js'
import type { Person, Viewer } from '../../core/types.js'
import {
  defaultTrackTypeId,
  type EmailStep,
  emailStepsOf,
  isLesson,
  stepsOf,
  type Track,
} from '../content.js'
import { type AudienceContext, hasLessons, leaderIds, matchesAudience } from '../model.js'
import type {
  BaitReport,
  LearningPeopleSource,
  OwnBait,
  TrackEmailStatus,
  TrackEmailSummary,
} from '../ports.js'
import type { LearningRepository } from '../repository.js'
import { canManageLearning } from '../service.js'
import {
  type EmailNumbers,
  EmailResults,
  type EmailTotals,
  previewText,
  type SendGroup,
  upcomingGroups,
} from './board.js'
import type { TrackEmailConfig } from './config.js'
import {
  type Campaign,
  type EmailEvent,
  type EmailEventKind,
  type EmailSend,
  funnelOf,
  type OutcomeKind,
  type SendingSettings,
  type SendKind,
} from './model.js'
import { addDays, addMonths, type CampaignPlan, planProblem } from './plan.js'
import type { TrackEmailRepository } from './repository.js'
import {
  contentViolation,
  escapeHtml,
  fromAddress,
  lookalikeDomain,
  type RenderedEmail,
  renderScenario,
  type Scenario,
  type ScenarioClue,
  scenarioByKey,
  scenarios,
} from './scenarios.js'
import { momentWithin } from './schedule.js'
import { maskEmail, type SendProvider } from './send-provider.js'

export type TrackEmailErrorCode =
  'forbidden' | 'not_found' | 'invalid_state' | 'no_audience' | 'no_scenario' | 'no_sender' | 'invalid_plan'

export class TrackEmailError extends Error {
  constructor(readonly code: TrackEmailErrorCode) {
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

export type EmailBoard = {
  sending: { enabled: boolean; provider: SendProvider['id']; testOnly: boolean; plainReady: boolean }
  scenarios: ScenarioView[]
  teams: { id: string; name: string }[]
  positions: { id: string; title: string; archived: boolean }[]
  people: { id: string; name: string }[]
  securityTrained: number
}

export type TrackEmailBoard = {
  title: string
  hasLessons: boolean
  sending: EmailBoard['sending']
  emails: (TrackEmailSummary & { steps: number; plan: Track['emailPlan'] }) | null
  settings: { review: boolean; allPaused: boolean }
  totals: EmailTotals
  steps: ({
    id: string
    type: SendKind
    title: string
    detail: string
    timing: 'first' | 'next' | 'after_lessons'
    ready: boolean
  } & EmailNumbers)[]
  baits: (ScenarioView & EmailNumbers)[]
  upcoming: {
    pending: number
    groups: {
      id: string
      type: SendKind
      title: string
      scenario: string | null
      count: number
      from: string
      to: string
      review: 'pending' | 'approved' | null
      preview: { from: string; subject: string; text: string } | null
    }[]
  }
  history: {
    id: string
    at: string
    kind: EmailEventKind
    email: string | null
    actor: string | null
    count: number | null
  }[]
}

export type SettingsChange = { review?: boolean; allPaused?: boolean }

export type Landing = {
  scenario: { label: string; clues: ScenarioClue[] } | null
  retrainUrl: string | null
  reported: boolean
}

export type TestResult = { to: string; delivered: boolean; dryRun: boolean }

export type EmailAction = 'start' | 'pause' | 'resume' | 'finish'

const historyLimit = 40
const dayMs = 24 * 60 * 60 * 1000
const emptyFunnel = { planned: 0, sent: 0, clicked: 0, submitted: 0, reported: 0 }

type TrackSource = Pick<
  LearningRepository,
  'listTracks' | 'saveTrack' | 'listLessonCompletions' | 'listTrackCompletions'
>

export function planOf(track: Track): CampaignPlan {
  return { ...track.emailPlan, emailsPerPerson: Math.max(1, emailStepsOf(track).length) }
}

export function campaignTrack(campaign: Campaign, id: string): Track {
  const count = Math.max(1, campaign.plan.emailsPerPerson)
  const { emailsPerPerson: _count, ...plan } = campaign.plan
  return {
    id,
    title: campaign.name,
    type: defaultTrackTypeId,
    required: false,
    audience: campaign.audience,
    emailPlan: plan,
    units: [
      {
        id: 'emails',
        title: 'E-mails',
        icon: 'envelope-simple',
        framing: 'scam',
        steps: Array.from({ length: count }, (_, index) => ({
          id: `email-${index + 1}`,
          kind: 'email' as const,
          title: `Isca ${index + 1}`,
          email: { type: 'bait' as const, scenarioKeys: [...campaign.scenarioKeys] },
        })),
      },
    ],
  }
}

export class TrackEmailService {
  constructor(
    private readonly deps: {
      repository: TrackEmailRepository
      tracks: TrackSource
      people: LearningPeopleSource
      provider: SendProvider
      config: TrackEmailConfig
      orgDomain: string
      orgName?: string
      securityTrackId: string
      now?: () => Date
      newId?: () => string
      newToken?: () => string
      random?: () => number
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
    if (!canManageLearning(viewer)) throw new TrackEmailError('forbidden')
  }

  isReady(scenario: Scenario): boolean {
    if (!this.deps.config.sendingEnabled) return true
    return this.deps.config.senderDomains.includes(lookalikeDomain(scenario, this.deps.orgDomain))
  }

  private stepReady(step: EmailStep): boolean {
    if (step.email.type === 'plain') return Boolean(this.deps.config.plainFrom)
    return step.email.scenarioKeys.some((key) => {
      const scenario = scenarioByKey(key)
      return Boolean(scenario && this.isReady(scenario))
    })
  }

  private allowed(email: string): boolean {
    const list = this.deps.config.allowlist
    return list.length === 0 || list.includes(email.toLowerCase())
  }

  private appBase() {
    return this.deps.config.appUrl.replace(/\/$/, '')
  }

  private link(token: string) {
    return `${this.deps.config.publicUrl.replace(/\/$/, '')}/public/phishing/${encodeURIComponent(token)}`
  }

  private reachable(people: readonly Person[]): Person[] {
    return people.filter(
      (person) => person.status === 'active' && Boolean(person.workEmail) && this.allowed(person.workEmail),
    )
  }

  private async trained(): Promise<Set<string>> {
    const done = await this.deps.tracks.listTrackCompletions(this.deps.securityTrackId)
    return new Set(done.map((item) => item.personId))
  }

  private async audience(track: Track, people: readonly Person[]): Promise<Person[]> {
    const context: AudienceContext = { leaders: leaderIds(people), trained: await this.trained() }
    return this.reachable(people).filter((person) => matchesAudience(person, track.audience, context))
  }

  async board(viewer: Viewer): Promise<EmailBoard> {
    this.guard(viewer)
    const people = await this.deps.people.listPeople()
    const trained = await this.trained()
    return {
      sending: this.sendingState(),
      scenarios: this.scenarioViews(),
      teams: (await (this.deps.people.listTeams?.() ?? Promise.resolve([])))
        .map((team) => ({ id: team.id, name: team.name }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
      positions: (await (this.deps.people.listPositions?.() ?? Promise.resolve([])))
        .map((position) => ({
          id: position.id,
          title: positionLabel(position),
          archived: !isSelectable(position),
        }))
        .sort((a, b) => a.title.localeCompare(b.title, 'pt-BR')),
      people: people
        .filter((person) => person.status !== 'offboarded')
        .map((person) => ({ id: person.id, name: person.name }))
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
      securityTrained: this.reachable(people).filter((person) => trained.has(person.id)).length,
    }
  }

  private sendingState(): EmailBoard['sending'] {
    return {
      enabled: this.deps.config.sendingEnabled,
      provider: this.deps.provider.id,
      testOnly: this.deps.config.allowlist.length > 0,
      plainReady: Boolean(this.deps.config.plainFrom),
    }
  }

  private scenarioViews(): ScenarioView[] {
    return scenarios.map((scenario) => ({
      key: scenario.key,
      label: scenario.label,
      difficulty: scenario.difficulty,
      fromAddress: fromAddress(scenario, this.deps.orgDomain),
      ready: this.isReady(scenario),
    }))
  }

  private async log(
    kind: EmailEventKind,
    details: Partial<Pick<EmailEvent, 'trackId' | 'stepId' | 'scenarioKey' | 'actorId' | 'count'>> = {},
  ) {
    await this.deps.repository.addEvent({
      id: this.newId(),
      at: this.now().toISOString(),
      kind,
      trackId: details.trackId ?? null,
      stepId: details.stepId ?? null,
      scenarioKey: details.scenarioKey ?? null,
      actorId: details.actorId ?? null,
      count: details.count ?? null,
    })
  }

  private async sendsOf(trackId: string): Promise<EmailSend[]> {
    const [campaigns, sends] = await Promise.all([
      this.deps.repository.listCampaigns(),
      this.deps.repository.listSends(),
    ])
    const own = new Set(campaigns.filter((run) => run.trackId === trackId).map((run) => run.id))
    return sends.filter(
      (send) =>
        !send.test && (send.campaignId ? own.has(send.campaignId) : trackId === this.deps.securityTrackId),
    )
  }

  private reviewOf(track: Track, settings: SendingSettings): boolean {
    return track.emailReview ?? settings.review
  }

  private timingOf(track: Track, step: EmailStep): 'first' | 'next' | 'after_lessons' {
    const steps = stepsOf(track)
    const before = steps.slice(
      0,
      steps.findIndex((item) => item.id === step.id),
    )
    const previous = before.at(-1)
    if (!previous) return 'first'
    return isLesson(previous) ? 'after_lessons' : 'next'
  }

  private previewOf(
    group: SendGroup,
    step: EmailStep | undefined,
    track: Track,
    reader: Person | undefined,
  ): { from: string; subject: string; text: string } | null {
    const [send] = group.sends
    if (!send || !reader) return null
    const scenario = group.scenarioKey ? scenarioByKey(group.scenarioKey) : undefined
    if (group.type === 'plain' ? !step : !scenario) return null
    const email = step && group.type === 'plain' ? this.renderPlain(step, track, reader, '') : null
    const shown =
      email ??
      renderScenario(scenario as Scenario, {
        personName: reader.preferredName ?? reader.name,
        orgDomain: this.deps.orgDomain,
        link: this.link('preview'),
        seed: send.token,
      })
    return {
      from: shown.fromAddress ? `${shown.fromName} <${shown.fromAddress}>` : shown.fromName,
      subject: shown.subject,
      text: previewText(shown.text),
    }
  }

  async trackBoard(viewer: Viewer, trackId: string): Promise<TrackEmailBoard> {
    this.guard(viewer)
    const track = await this.track(trackId)
    const { repository } = this.deps
    const [settings, sends, events, people] = await Promise.all([
      repository.settings(),
      this.sendsOf(trackId),
      repository.listEvents(historyLimit, trackId),
      this.deps.people.listPeople(),
    ])
    const outcomes = await repository.listOutcomes(
      sends.filter((send) => send.state === 'sent').map((send) => send.id),
    )
    const steps = emailStepsOf(track)
    const results = new EmailResults(sends, outcomes, hasLessons(track))
    const groups = upcomingGroups(sends)
    const stepOf = new Map(steps.map((step) => [step.id, step]))
    const label = (key: string | null) => (key ? (scenarioByKey(key)?.label ?? key) : null)
    const names = new Map(people.map((person) => [person.id, person.preferredName ?? person.name]))
    const reader = people.find((person) => person.id === viewer.personId)
    const used = new Set([
      ...steps.flatMap((step) => (step.email.type === 'bait' ? step.email.scenarioKeys : [])),
      ...results.scenarioKeys(),
    ])
    return {
      title: track.title,
      hasLessons: hasLessons(track),
      sending: this.sendingState(),
      emails:
        steps.length > 0
          ? { ...(await this.summary(trackId)), steps: steps.length, plan: track.emailPlan }
          : null,
      settings: { review: this.reviewOf(track, settings), allPaused: settings.paused },
      totals: results.totals(steps),
      steps: steps.map((step) => ({
        id: step.id,
        type: step.email.type,
        title: step.title,
        detail:
          step.email.type === 'plain'
            ? step.email.subject
            : step.email.scenarioKeys.map((key) => label(key)).join(', '),
        timing: this.timingOf(track, step),
        ready: this.stepReady(step),
        ...results.ofStep(step),
      })),
      baits: this.scenarioViews()
        .filter((scenario) => used.has(scenario.key))
        .map((scenario) => ({ ...scenario, ...results.ofScenario(scenario.key) })),
      upcoming: {
        pending: groups.filter((group) => group.review === 'pending').length,
        groups: groups.map((group) => {
          const step = group.stepId ? stepOf.get(group.stepId) : undefined
          return {
            id: group.id,
            type: group.type,
            title: step?.title ?? label(group.scenarioKey) ?? '',
            scenario: label(group.scenarioKey),
            count: group.sends.length,
            from: group.sends[0]?.scheduledFor ?? '',
            to: group.sends.at(-1)?.scheduledFor ?? '',
            review: group.review,
            preview: this.previewOf(group, step, track, reader),
          }
        }),
      },
      history: events.map((event) => ({
        id: event.id,
        at: event.at,
        kind: event.kind,
        email: (event.stepId ? stepOf.get(event.stepId)?.title : null) ?? label(event.scenarioKey),
        actor: event.actorId ? (names.get(event.actorId) ?? null) : null,
        count: event.count,
      })),
    }
  }

  async changeSettings(viewer: Viewer, trackId: string, change: SettingsChange): Promise<TrackEmailBoard> {
    this.guard(viewer)
    const track = await this.track(trackId)
    const settings = await this.deps.repository.settings()
    const actorId = viewer.personId
    const { review } = change
    if (review !== undefined && review !== this.reviewOf(track, settings)) {
      await this.deps.tracks.saveTrack({ ...track, emailReview: review })
      await this.log(review ? 'review_on' : 'review_off', { trackId, actorId })
    }
    const { allPaused } = change
    if (allPaused !== undefined && allPaused !== settings.paused) {
      await this.deps.repository.saveSettings({ ...settings, paused: allPaused })
      await this.log(allPaused ? 'all_paused' : 'all_resumed', { actorId })
    }
    return this.trackBoard(viewer, trackId)
  }

  async review(
    viewer: Viewer,
    trackId: string,
    groupId: string,
    decision: 'approve' | 'reject',
  ): Promise<TrackEmailBoard> {
    this.guard(viewer)
    await this.track(trackId)
    const group = upcomingGroups(await this.sendsOf(trackId)).find((item) => item.id === groupId)
    if (group?.review !== 'pending') throw new TrackEmailError('invalid_state')
    const runs = new Map((await this.deps.repository.listCampaigns()).map((run) => [run.id, run]))
    const now = this.now()
    for (const send of group.sends) {
      if (decision === 'reject') {
        await this.deps.repository.saveSend({ ...send, state: 'canceled' })
        continue
      }
      const run = send.campaignId ? runs.get(send.campaignId) : undefined
      const late = new Date(send.scheduledFor).getTime() <= now.getTime()
      await this.deps.repository.saveSend({
        ...send,
        review: 'approved',
        scheduledFor:
          late && run ? momentWithin(now, 3, run.plan, () => this.random()).toISOString() : send.scheduledFor,
      })
    }
    await this.log(decision === 'approve' ? 'approved' : 'rejected', {
      trackId,
      stepId: group.stepId,
      scenarioKey: group.scenarioKey,
      actorId: viewer.personId,
      count: group.sends.length,
    })
    return this.trackBoard(viewer, trackId)
  }

  private async runs(trackId: string): Promise<Campaign[]> {
    return (await this.deps.repository.listCampaigns())
      .filter((campaign) => campaign.trackId === trackId && campaign.status !== 'draft')
      .sort((a, b) => (a.startedAt ?? a.createdAt).localeCompare(b.startedAt ?? b.createdAt))
  }

  private async latestRun(trackId: string): Promise<Campaign | undefined> {
    return (await this.runs(trackId)).at(-1)
  }

  async locked(trackId: string): Promise<boolean> {
    const run = await this.latestRun(trackId)
    return run?.status === 'running' || run?.status === 'paused'
  }

  async summary(trackId: string): Promise<TrackEmailSummary> {
    const run = await this.latestRun(trackId)
    if (!run) {
      return {
        status: 'idle',
        round: 0,
        startedAt: null,
        nextSendAt: null,
        nextRoundAt: null,
        funnel: { ...emptyFunnel },
      }
    }
    const sends = await this.deps.repository.listSends({ campaignId: run.id })
    const outcomes = await this.deps.repository.listOutcomes(sends.map((send) => send.id))
    const next = sends
      .filter((send) => send.state === 'scheduled')
      .map((send) => send.scheduledFor)
      .sort()[0]
    return {
      status: run.status as TrackEmailStatus,
      round: run.round,
      startedAt: run.startedAt,
      nextSendAt: next ?? null,
      nextRoundAt: run.status === 'finished' ? null : run.nextRoundAt,
      funnel: funnelOf(sends, outcomes),
    }
  }

  private async track(trackId: string): Promise<Track> {
    const found = (await this.deps.tracks.listTracks()).find((track) => track.id === trackId)
    if (!found) throw new TrackEmailError('not_found')
    return found
  }

  async run(viewer: Viewer, trackId: string, action: EmailAction): Promise<TrackEmailSummary> {
    this.guard(viewer)
    if (action === 'start') await this.start(viewer, trackId)
    else {
      await this.move(trackId, action)
      const kind = { pause: 'paused', resume: 'resumed', finish: 'finished' } as const
      await this.log(kind[action], { trackId, actorId: viewer.personId })
    }
    return this.summary(trackId)
  }

  private async start(viewer: Viewer, trackId: string): Promise<Campaign> {
    const track = await this.track(trackId)
    if (await this.locked(trackId)) throw new TrackEmailError('invalid_state')
    const steps = emailStepsOf(track)
    if (steps.length === 0) throw new TrackEmailError('no_scenario')
    if (steps.some((step) => step.email.type === 'plain') && !this.deps.config.plainFrom)
      throw new TrackEmailError('no_sender')
    if (!steps.every((step) => this.stepReady(step))) throw new TrackEmailError('no_scenario')
    const plan = planOf(track)
    if (planProblem(plan)) throw new TrackEmailError('invalid_plan')
    if ((await this.audience(track, await this.deps.people.listPeople())).length === 0)
      throw new TrackEmailError('no_audience')
    const now = this.now()
    const run: Campaign = {
      id: this.newId(),
      trackId: track.id,
      name: track.title,
      scenarioKeys: [
        ...new Set(steps.flatMap((step) => (step.email.type === 'bait' ? step.email.scenarioKeys : []))),
      ],
      audience: track.audience,
      plan,
      status: 'running',
      createdBy: viewer.personId,
      createdAt: now.toISOString(),
      startedBy: viewer.personId,
      startedAt: now.toISOString(),
      round: 1,
      nextRoundAt: plan.everyMonths > 0 ? addMonths(now, plan.everyMonths).toISOString() : null,
    }
    await this.deps.repository.saveCampaign(run)
    await this.log('started', { trackId: track.id, actorId: viewer.personId })
    if (!(await this.deps.repository.settings()).paused) await this.schedule(run, track, now)
    return run
  }

  private async move(trackId: string, action: Exclude<EmailAction, 'start'>): Promise<Campaign> {
    const run = await this.latestRun(trackId)
    if (!run) throw new TrackEmailError('invalid_state')
    if (action === 'finish') {
      if (run.status === 'finished') throw new TrackEmailError('invalid_state')
      for (const send of await this.deps.repository.listSends({ campaignId: run.id })) {
        if (send.state === 'scheduled') await this.deps.repository.saveSend({ ...send, state: 'canceled' })
      }
      const finished: Campaign = { ...run, status: 'finished', nextRoundAt: null }
      await this.deps.repository.saveCampaign(finished)
      return finished
    }
    const from = action === 'pause' ? 'running' : 'paused'
    if (run.status !== from) throw new TrackEmailError('invalid_state')
    const moved: Campaign = { ...run, status: action === 'pause' ? 'paused' : 'running' }
    await this.deps.repository.saveCampaign(moved)
    return moved
  }

  private async history(personId: string): Promise<{ key: string; at: number }[]> {
    const sends = await this.deps.repository.listSends({ personId })
    return sends
      .filter((send) => !send.test && send.state !== 'canceled' && send.scenarioKey !== null)
      .map((send) => ({ key: send.scenarioKey as string, at: new Date(send.scheduledFor).getTime() }))
  }

  private async level(personId: string): Promise<number> {
    const sends = (await this.deps.repository.listSends({ personId })).filter(
      (send) => !send.test && send.kind === 'bait',
    )
    if (sends.length === 0) return 1
    const outcomes = await this.deps.repository.listOutcomes(sends.map((send) => send.id))
    const score = outcomes.reduce((sum, item) => sum + (item.kind === 'reported' ? 1 : -1), 0)
    return Math.min(3, Math.max(1, score + 1))
  }

  private pick(
    pool: Scenario[],
    used: { key: string; at: number }[],
    at: Date,
    plan: CampaignPlan,
    level: number,
  ): Scenario | undefined {
    const distance = (scenario: Scenario) =>
      Math.min(
        Number.POSITIVE_INFINITY,
        ...used.filter((item) => item.key === scenario.key).map((item) => Math.abs(item.at - at.getTime())),
      )
    const fresh = pool.filter((scenario) => distance(scenario) >= plan.repeatAfterDays * dayMs)
    if (fresh.length > 0) {
      const closest = Math.min(...fresh.map((scenario) => Math.abs(scenario.difficulty - level)))
      const fitting = fresh.filter((scenario) => Math.abs(scenario.difficulty - level) === closest)
      return fitting[Math.floor(this.random() * fitting.length) % fitting.length]
    }
    return [...pool].sort((a, b) => distance(b) - distance(a))[0]
  }

  private poolOf(step: EmailStep): Scenario[] {
    if (step.email.type !== 'bait') return []
    return step.email.scenarioKeys
      .map((key) => scenarioByKey(key))
      .filter((scenario): scenario is Scenario => Boolean(scenario && this.isReady(scenario)))
  }

  private async schedule(run: Campaign, track: Track, now: Date): Promise<number> {
    const people = await this.audience(track, await this.deps.people.listPeople())
    const sends = (await this.deps.repository.listSends({ campaignId: run.id })).filter(
      (send) => send.round === run.round,
    )
    const done = new Map<string, Set<string>>()
    for (const item of await this.deps.tracks.listLessonCompletions()) {
      if (item.trackId !== track.id) continue
      done.set(item.personId, (done.get(item.personId) ?? new Set()).add(item.lessonId))
    }
    const plan = planOf(track)
    const random = () => this.random()
    const review = this.reviewOf(track, await this.deps.repository.settings())
    let planned = 0
    let blocked = 0
    for (const person of people) {
      const finished = done.get(person.id) ?? new Set<string>()
      const mine = new Map(
        sends.filter((send) => send.personId === person.id).map((send) => [send.stepId, send]),
      )
      let used: { key: string; at: number }[] | null = null
      let level = 1
      let previous: Date | null = null
      for (const step of stepsOf(track)) {
        if (isLesson(step)) {
          if (!finished.has(step.id)) break
          continue
        }
        const existing = mine.get(step.id)
        if (existing) {
          previous = new Date(existing.scheduledFor)
          continue
        }
        if (!this.stepReady(step)) {
          blocked += 1
          break
        }
        const at: Date = previous
          ? momentWithin(
              new Date(Math.max(addDays(previous, plan.gapDays).getTime(), now.getTime())),
              3,
              plan,
              random,
              new Date(Math.max(previous.getTime(), now.getTime())),
            )
          : momentWithin(now, plan.windowDays, plan, random)
        let scenarioKey: string | null = null
        if (step.email.type === 'bait') {
          if (!used) {
            used = await this.history(person.id)
            level = await this.level(person.id)
          }
          const scenario = this.pick(this.poolOf(step), used, at, plan, level)
          if (!scenario) break
          scenarioKey = scenario.key
          used.push({ key: scenario.key, at: at.getTime() })
        }
        const added = await this.deps.repository.addSend({
          id: this.newId(),
          campaignId: run.id,
          personId: person.id,
          kind: step.email.type,
          stepId: step.id,
          round: run.round,
          scenarioKey,
          token: this.newToken(),
          scheduledFor: at.toISOString(),
          state: 'scheduled',
          sentAt: null,
          test: false,
          review: review ? 'pending' : null,
        })
        if (!added) break
        previous = at
        planned += 1
      }
    }
    if (planned > 0) await this.log(review ? 'held' : 'scheduled', { trackId: track.id, count: planned })
    if (blocked > 0) await this.logSkipped(track.id, blocked, now)
    return planned
  }

  private async logSkipped(trackId: string, count: number, now: Date) {
    const told = (await this.deps.repository.listEvents(historyLimit, trackId)).some(
      (event) =>
        event.kind === 'skipped' &&
        event.trackId === trackId &&
        now.getTime() - new Date(event.at).getTime() < dayMs,
    )
    if (!told) await this.log('skipped', { trackId, count })
  }

  private renderPlain(step: EmailStep, track: Track, person: Person, token: string): RenderedEmail {
    if (step.email.type !== 'plain') throw new TrackEmailError('no_scenario')
    const firstName = (person.preferredName ?? person.name).trim().split(/\s+/)[0] ?? ''
    const lines = [firstName ? `Olá, ${firstName},` : 'Olá,', ...step.email.body]
    const link = hasLessons(track)
      ? `${this.appBase()}/me/tracks?track=${encodeURIComponent(track.id)}&email=${encodeURIComponent(token)}`
      : null
    const cta = 'Abrir a trilha'
    const text = `${lines.join('\n\n')}${link ? `\n\n${cta}: ${link}` : ''}`
    const paragraphs = lines
      .map((line) => `<p style="margin:0 0 14px;line-height:1.5">${escapeHtml(line)}</p>`)
      .join('')
    const button = link
      ? `<p style="margin:22px 0"><a href="${escapeHtml(link)}" style="background:#26326b;color:#fff;text-decoration:none;padding:12px 20px;border-radius:6px;display:inline-block;font-weight:700">${escapeHtml(cta)}</a></p>`
      : ''
    const fromName = this.deps.orgName ?? track.title
    return {
      scenarioKey: '',
      subject: step.email.subject,
      fromName,
      fromAddress: this.deps.config.plainFrom ?? '',
      text,
      html: `<!doctype html><html><body style="font-family:Arial,Helvetica,sans-serif;color:#222;max-width:560px;margin:0 auto;padding:24px"><p style="font-weight:700;font-size:18px;margin:0 0 18px">${escapeHtml(fromName)}</p>${paragraphs}${button}</body></html>`,
    }
  }

  private render(send: EmailSend, person: Person, track: Track | undefined): RenderedEmail {
    if (send.kind === 'plain') {
      const step = track ? emailStepsOf(track).find((item) => item.id === send.stepId) : undefined
      if (!step || !track || !this.deps.config.plainFrom) throw new TrackEmailError('no_sender')
      return this.renderPlain(step, track, person, send.token)
    }
    const scenario = send.scenarioKey ? scenarioByKey(send.scenarioKey) : undefined
    if (!scenario) throw new TrackEmailError('no_scenario')
    const email = renderScenario(scenario, {
      personName: person.preferredName ?? person.name,
      orgDomain: this.deps.orgDomain,
      link: this.link(send.token),
      seed: send.token,
    })
    if (contentViolation(`${email.subject} ${email.text}`)) throw new TrackEmailError('no_scenario')
    return email
  }

  private async deliver(
    send: EmailSend,
    person: Person,
    track?: Track,
  ): Promise<{ delivered: boolean; dryRun: boolean }> {
    const email = this.render(send, person, track)
    const provider = this.deps.config.sendingEnabled ? this.deps.provider : null
    if (!provider) return { delivered: false, dryRun: true }
    return provider.send({ ...email, to: person.workEmail })
  }

  async sendTest(viewer: Viewer, scenarioKey: string): Promise<TestResult> {
    this.guard(viewer)
    const scenario = scenarioByKey(scenarioKey)
    if (!scenario || !this.isReady(scenario)) throw new TrackEmailError('no_scenario')
    const person = (await this.deps.people.listPeople()).find((item) => item.id === viewer.personId)
    if (!person?.workEmail) throw new TrackEmailError('no_audience')
    const now = this.now().toISOString()
    const send: EmailSend = {
      id: this.newId(),
      campaignId: null,
      personId: person.id,
      kind: 'bait',
      stepId: null,
      round: null,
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

  async convertCampaigns(): Promise<number> {
    const legacy = (await this.deps.repository.listCampaigns()).filter((campaign) => !campaign.trackId)
    if (legacy.length === 0) return 0
    const taken = new Set((await this.deps.tracks.listTracks()).map((track) => track.id))
    for (const campaign of legacy) {
      let id = `isca-${campaign.id
        .replace(/[^a-z0-9]/gi, '')
        .slice(0, 8)
        .toLowerCase()}`
      while (taken.has(id)) id = `${id}-${taken.size}`
      taken.add(id)
      const track = campaignTrack(campaign, id)
      await this.deps.tracks.saveTrack(track)
      const count = emailStepsOf(track).length
      const sends = await this.deps.repository.listSends({ campaignId: campaign.id })
      const byPerson = new Map<string, EmailSend[]>()
      for (const send of sends) byPerson.set(send.personId, [...(byPerson.get(send.personId) ?? []), send])
      for (const list of byPerson.values()) {
        const ordered = [...list].sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor))
        for (const [index, send] of ordered.entries()) {
          if (send.stepId) continue
          await this.deps.repository.saveSend({
            ...send,
            kind: 'bait',
            stepId: `email-${(index % count) + 1}`,
            round: Math.floor(index / count) + 1,
          })
        }
      }
      await this.deps.repository.saveCampaign({ ...campaign, trackId: id })
    }
    return legacy.length
  }

  async dispatchDue(): Promise<{ sent: number; failed: number }> {
    await this.convertCampaigns()
    if ((await this.deps.repository.settings()).paused) return { sent: 0, failed: 0 }
    const now = this.now()
    const runs = (await this.deps.repository.listCampaigns()).filter(
      (campaign) => campaign.status === 'running' && campaign.startedBy && campaign.trackId,
    )
    const tracks = new Map((await this.deps.tracks.listTracks()).map((track) => [track.id, track]))
    const peopleList = await this.deps.people.listPeople()
    const people = new Map(peopleList.map((person) => [person.id, person]))
    let sent = 0
    let failed = 0
    for (const found of runs) {
      const track = tracks.get(found.trackId as string)
      if (!track) continue
      const run = await this.nextRound(found, now)
      await this.schedule(run, track, now)
      const sends = await this.deps.repository.listSends({ campaignId: run.id })
      const before = { sent, failed }
      for (const send of sends) {
        if (send.review === 'pending') continue
        if (send.state !== 'scheduled' || new Date(send.scheduledFor).getTime() > now.getTime()) continue
        const person = people.get(send.personId)
        if (person?.status !== 'active' || !person.workEmail || !this.allowed(person.workEmail)) {
          await this.deps.repository.saveSend({ ...send, state: 'canceled' })
          continue
        }
        await this.deps.repository.saveSend({ ...send, state: 'sent', sentAt: now.toISOString() })
        try {
          await this.deliver(send, person, track)
          sent += 1
        } catch {
          await this.deps.repository.saveSend({ ...send, state: 'failed', sentAt: null })
          failed += 1
        }
      }
      if (sent > before.sent) await this.log('sent', { trackId: track.id, count: sent - before.sent })
      if (failed > before.failed)
        await this.log('failed', { trackId: track.id, count: failed - before.failed })
      if (!run.nextRoundAt && (await this.roundDone(run, track, peopleList)))
        await this.deps.repository.saveCampaign({ ...run, status: 'finished' })
    }
    return { sent, failed }
  }

  private async roundDone(run: Campaign, track: Track, people: readonly Person[]): Promise<boolean> {
    const sends = (await this.deps.repository.listSends({ campaignId: run.id })).filter(
      (send) => send.round === run.round,
    )
    if (sends.some((send) => send.state === 'scheduled')) return false
    const steps = emailStepsOf(track).map((step) => step.id)
    const audience = await this.audience(track, people)
    return audience.every((person) =>
      steps.every((stepId) => sends.some((send) => send.personId === person.id && send.stepId === stepId)),
    )
  }

  private async nextRound(run: Campaign, now: Date): Promise<Campaign> {
    if (!run.nextRoundAt || new Date(run.nextRoundAt).getTime() > now.getTime()) return run
    let nextRoundAt = new Date(run.nextRoundAt)
    while (nextRoundAt.getTime() <= now.getTime()) nextRoundAt = addMonths(nextRoundAt, run.plan.everyMonths)
    const next: Campaign = { ...run, round: run.round + 1, nextRoundAt: nextRoundAt.toISOString() }
    await this.deps.repository.saveCampaign(next)
    return next
  }

  private retrainUrl(scenario: Scenario | undefined): string | null {
    if (!scenario) return null
    return `${this.appBase()}/me/tracks/${encodeURIComponent(this.deps.securityTrackId)}/lessons/${encodeURIComponent(scenario.retrainLessonId)}`
  }

  private async record(token: string, kind: OutcomeKind): Promise<EmailSend | undefined> {
    const send = await this.deps.repository.findSendByToken(token)
    if (!send || send.state === 'canceled' || send.kind !== 'bait') return undefined
    await this.deps.repository.addOutcome({ sendId: send.id, kind, at: this.now().toISOString() })
    return send
  }

  async landing(token: string): Promise<Landing | undefined> {
    const send = await this.record(token, 'clicked')
    if (!send) return undefined
    const scenario = send.scenarioKey ? scenarioByKey(send.scenarioKey) : undefined
    const outcomes = await this.deps.repository.listOutcomes([send.id])
    return {
      scenario: scenario ? { label: scenario.label, clues: scenario.clues } : null,
      retrainUrl: this.retrainUrl(scenario),
      reported: outcomes.some((item) => item.kind === 'reported'),
    }
  }

  async ownBaits(personId: string): Promise<OwnBait[]> {
    const sends = (await this.deps.repository.listSends({ personId })).filter(
      (send) => send.kind === 'bait' && send.state === 'sent' && !send.test,
    )
    if (sends.length === 0) return []
    const outcomes = await this.deps.repository.listOutcomes(sends.map((send) => send.id))
    return sends
      .flatMap((send): OwnBait[] => {
        const own = outcomes.filter((item) => item.sendId === send.id)
        const theme = (send.scenarioKey ? scenarioByKey(send.scenarioKey)?.label : undefined) ?? 'E-mail'
        const at = (kind: OutcomeKind) => own.find((item) => item.kind === kind)?.at
        const bite = at('submitted')
          ? { result: 'submitted' as const, at: at('submitted') as string }
          : at('clicked')
            ? { result: 'clicked' as const, at: at('clicked') as string }
            : null
        const report = at('reported')
        return [
          ...(report ? [{ theme, result: 'reported' as const, at: report }] : []),
          ...(bite ? [{ theme, ...bite }] : []),
        ]
      })
      .sort((left, right) => right.at.localeCompare(left.at))
  }

  async reportOwn(personId: string, token: string): Promise<BaitReport | undefined> {
    const send = await this.deps.repository.findSendByToken(token)
    if (!send || send.personId !== personId || send.state === 'canceled' || send.kind !== 'bait')
      return undefined
    const scenario = send.scenarioKey ? scenarioByKey(send.scenarioKey) : undefined
    const first = await this.deps.repository.addOutcome({
      sendId: send.id,
      kind: 'reported',
      at: this.now().toISOString(),
    })
    return { clues: scenario?.clues.map((clue) => clue.where) ?? [], first }
  }

  async openOwn(personId: string, token: string): Promise<boolean> {
    const send = await this.deps.repository.findSendByToken(token)
    if (send?.personId !== personId || send.kind !== 'plain' || send.state !== 'sent') return false
    await this.deps.repository.addOutcome({ sendId: send.id, kind: 'clicked', at: this.now().toISOString() })
    return true
  }

  async report(token: string): Promise<boolean> {
    return Boolean(await this.record(token, 'reported'))
  }

  async submit(token: string): Promise<string | null | undefined> {
    const send = await this.record(token, 'submitted')
    if (!send) return undefined
    return this.retrainUrl(send.scenarioKey ? scenarioByKey(send.scenarioKey) : undefined)
  }
}
