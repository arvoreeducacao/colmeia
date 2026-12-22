import type { AgentAction } from '../agents/actions.js'
import type { CoreStore } from '../core/store.js'
import type { Viewer } from '../core/types.js'
import { localDate } from '../flows/engine.js'
import type { Launch, Launches } from '../launches/store.js'
import type { SlackDirect } from '../slack/web-api.js'
import {
  addDays,
  type BalanceFact,
  computeIndicators,
  employedOn,
  type Finding,
  type FunnelOpening,
  findFindings,
  type HiringPaceFacts,
  type IndicatorInput,
  type Insights,
  movementTeams,
  type Note,
  noteDue,
  nudgeText,
  type OverdueContacts,
  reconcileNote,
  type SurveyFact,
  WINDOW_DAYS,
  weekOf,
} from './model.js'
import type { InsightStore } from './store.js'

export class InsightsError extends Error {
  constructor(
    readonly code: 'forbidden' | 'not_found' | 'invalid_state',
    message: string,
  ) {
    super(message)
  }
}

export type InsightSources = {
  funnel(): Promise<FunnelOpening[]>
  hiringPace(): Promise<HiringPaceFacts>
  overdueContacts(): Promise<OverdueContacts>
  surveys(viewer: Viewer): Promise<SurveyFact[]>
  balances(viewer: Viewer): Promise<BalanceFact[]>
}

export type InsightsDeps = {
  core: Pick<CoreStore, 'listPeople' | 'listTeams' | 'readFieldOfMany'>
  store: InsightStore
  sources: InsightSources
  slack: SlackDirect | null
  actions?: { record(entry: Omit<AgentAction, 'id' | 'occurredAt'>): Promise<unknown> }
  launches?: Launches
  systemReader?: Viewer
  baseUrl: string
  timeZone?: string
  now?: () => Date
}

const AGENT = 'insights'
const PURPOSE = 'people_indicators'
const SYSTEM_READ = 'climate_signals'
export const INDICATORS_FRESH_MS = 60_000

const settle = async <T>(load: () => Promise<T>, fallback: T, label: string): Promise<T> => {
  try {
    return await load()
  } catch (error) {
    console.error(`insights could not read ${label}`, error instanceof Error ? error.message : error)
    return fallback
  }
}

export function managesInsights(viewer: Viewer): boolean {
  return viewer.roles.includes('people_team') || viewer.roles.includes('admin')
}

export class InsightsService {
  private ticker: ReturnType<typeof setInterval> | null = null
  private readonly computed = new Map<
    string,
    { at: number; result: Promise<{ input: IndicatorInput; indicators: Insights['indicators'] }> }
  >()

  constructor(private readonly deps: InsightsDeps) {}

  private now(): Date {
    return this.deps.now?.() ?? new Date()
  }

  private today(): string {
    return localDate(this.now(), this.deps.timeZone ?? 'America/Sao_Paulo')
  }

  private async weeklyReader(): Promise<Viewer | null> {
    const { launches, systemReader } = this.deps
    if (!launches || !systemReader) return null
    const launch = await settle<Launch | null>(() => launches.get(SYSTEM_READ), null, 'the launch switch')
    return launch?.enabled ? systemReader : null
  }

  private async input(viewer: Viewer | null, readExitTypes = true): Promise<IndicatorInput> {
    const today = this.today()
    const { sources } = this.deps
    const [people, teams, funnel, pace, overdue, surveys, balances] = await Promise.all([
      this.deps.core.listPeople(),
      this.deps.core.listTeams(),
      settle(() => sources.funnel(), [], 'the recruiting funnel'),
      settle<HiringPaceFacts | null>(() => sources.hiringPace(), null, 'the hiring history'),
      settle(() => sources.overdueContacts(), null, 'the leaders'),
      viewer ? settle(() => sources.surveys(viewer), [], 'the climate surveys') : [],
      viewer ? settle(() => sources.balances(viewer), [], 'the vacation balances') : [],
    ])
    const employed = people.filter((person) => employedOn(person, today))
    const leaders = new Set(employed.flatMap((person) => (person.leaderId ? [person.leaderId] : []))).size
    return {
      today,
      people,
      teams,
      exitTypes:
        readExitTypes && viewer?.roles.includes('people_team')
          ? await this.exitTypes(viewer, people, today)
          : null,
      funnel,
      pace,
      leaders,
      overdue,
      surveys,
      balances,
    }
  }

  private async exitTypes(viewer: Viewer, people: IndicatorInput['people'], today: string) {
    const from = addDays(today, -WINDOW_DAYS)
    const exited = people.filter(
      (person) => person.endDate && person.endDate > from && person.endDate <= today,
    )
    if (exited.length < 5) return new Map<string, string | null>()
    return settle(
      () =>
        this.deps.core.readFieldOfMany(
          viewer,
          exited.map((person) => person.id),
          'exit_type',
          PURPOSE,
        ),
      new Map<string, string | null>(),
      'the exit types',
    )
  }

  async current(viewer: Viewer): Promise<Insights> {
    if (!managesInsights(viewer))
      throw new InsightsError('forbidden', 'only the people team reads indicators')
    const { input, indicators } = await this.computedFor(viewer)
    return { indicators, note: await this.reconciled(input, indicators) }
  }

  private computedFor(viewer: Viewer) {
    const key = `${viewer.personId}:${[...viewer.roles].sort().join(',')}`
    const now = this.now().getTime()
    const cached = this.computed.get(key)
    if (cached && now - cached.at < INDICATORS_FRESH_MS) return cached.result
    const result = this.input(viewer).then((input) => ({ input, indicators: computeIndicators(input) }))
    this.computed.set(key, { at: now, result })
    result.catch(() => {
      if (this.computed.get(key)?.result === result) this.computed.delete(key)
    })
    return result
  }

  private async reconciled(
    input: IndicatorInput,
    indicators = computeIndicators(input),
  ): Promise<Note | null> {
    const note = await this.deps.store.latest()
    return note
      ? reconcileNote(note, indicators, movementTeams(input), (finding) =>
          nudgeText(finding, `${this.deps.baseUrl}${this.pathOf(finding)}`),
        )
      : null
  }

  async writeNote(): Promise<Note | null> {
    const latest = await this.deps.store.latest()
    if (!noteDue(latest, this.now())) return null
    const reader = await this.weeklyReader()
    const input = await this.input(reader, false)
    const findings = findFindings(input, computeIndicators(input)).map((finding) => ({
      ...finding,
      message: finding.action ? nudgeText(finding, `${this.deps.baseUrl}${this.pathOf(finding)}`) : null,
    }))
    const note = await this.deps.store.save(weekOf(input.today), findings)
    await this.deps.actions?.record({
      agent: AGENT,
      action: 'weekly_note',
      subjectRef: `insights:${note.week}`,
      input: null,
      output: { findings: findings.map((finding) => finding.kind), systemRead: reader !== null },
      error: null,
    })
    return note
  }

  private async findingOf(viewer: Viewer, findingId: string) {
    if (!managesInsights(viewer)) throw new InsightsError('forbidden', 'only the people team decides')
    const note = await this.reconciled(await this.input(null))
    const finding = note?.findings.find((item) => item.id === findingId)
    if (!note || !finding) throw new InsightsError('not_found', 'the finding is not in the latest note')
    return { note, finding }
  }

  private async replace(note: Note, changed: Finding): Promise<Finding> {
    await this.deps.store.update(
      note.id,
      note.findings.map((item) => (item.id === changed.id ? changed : item)),
    )
    return changed
  }

  async decide(
    viewer: Viewer,
    findingId: string,
    decision: 'approve' | 'dismiss',
    message?: string,
  ): Promise<Finding> {
    const { note, finding } = await this.findingOf(viewer, findingId)
    if (finding.status !== 'proposed')
      throw new InsightsError('invalid_state', 'the finding was already decided')
    const text = message?.trim() || finding.message
    return this.replace(note, {
      ...finding,
      status: decision === 'approve' ? 'approved' : 'dismissed',
      decidedBy: viewer.personId,
      decidedAt: this.now().toISOString(),
      sent: decision === 'approve' ? await this.nudge(finding, text) : null,
      message: decision === 'approve' ? text : finding.message,
    })
  }

  async undo(viewer: Viewer, findingId: string): Promise<Finding> {
    const { note, finding } = await this.findingOf(viewer, findingId)
    if (finding.status !== 'dismissed')
      throw new InsightsError('invalid_state', 'only a dismissed finding comes back')
    return this.replace(note, {
      ...finding,
      status: 'proposed',
      decidedBy: null,
      decidedAt: null,
      sent: null,
    })
  }

  private async nudge(finding: Finding, text: string | null): Promise<boolean> {
    const { slack } = this.deps
    if (!slack || !finding.action || !text) return false
    const people = await this.deps.core.listPeople()
    const leader = people.find((person) => person.id === finding.action?.leader.id)
    if (!leader) return false
    try {
      const userId = await slack.userByEmail(leader.workEmail.toLowerCase())
      if (!userId) return false
      await slack.direct(userId, { text })
      await this.deps.actions?.record({
        agent: AGENT,
        action: 'nudge_leader',
        subjectRef: `person:${leader.id}`,
        input: { finding: finding.id },
        output: null,
        error: null,
      })
      return true
    } catch (error) {
      console.error('insights nudge failed', error instanceof Error ? error.message : error)
      return false
    }
  }

  private pathOf(finding: Finding): string {
    if (finding.kind === 'opening_stuck') return '/openings'
    if (finding.kind === 'vacation_due') return '/time-off'
    return '/indicators'
  }

  start(intervalMs = 60 * 60 * 1000): void {
    if (this.ticker) return
    const run = () =>
      this.writeNote().catch((error: unknown) =>
        console.error('insights note failed', error instanceof Error ? error.message : error),
      )
    void run()
    this.ticker = setInterval(run, intervalMs)
    this.ticker.unref()
  }

  stop(): void {
    if (this.ticker) clearInterval(this.ticker)
    this.ticker = null
  }
}
