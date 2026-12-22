import { runAgentStep } from '../../agents/actions.js'
import { positionWithSeniority } from '../../core/positions.js'
import type { Person, Viewer } from '../../core/types.js'
import { isPeopleTeam } from '../../flows/policy.js'
import type { SlackDirect } from '../../slack/web-api.js'
import {
  AGENT,
  agentReader,
  firstName,
  logFailure,
  type RecruitingContext,
  RecruitingError,
  viewerReader,
} from '../context.js'
import { protectedTermsIn } from '../inclusion.js'
import type { SourcingService } from '../sourcing/service.js'
import type { Application, Candidate, Opening, OpeningDraft } from '../types.js'
import {
  type InternalCandidate,
  internalMatchPrompt,
  internalMatchSystem,
  type PoolEntryForPrompt,
  poolPickPrompt,
  poolPickSystem,
} from './prompts.js'
import type { InternalMatchStore, OpenedMatch } from './store.js'
import {
  editInputSchema,
  type InternalSignals,
  internalMatchOutputSchema,
  inviteInputSchema,
  MAX_INTERNAL_PICKS,
  MAX_POOL_PICKS,
  MIN_TENURE_DAYS,
  noSignals,
  POOL_MIN_SCORE,
  POOL_WINDOW_DAYS,
  poolPickOutputSchema,
  proposeInputSchema,
} from './types.js'

const DAY = 24 * 60 * 60 * 1000
const MAX_PEOPLE_IN_PROMPT = 120
const MAX_POOL_IN_PROMPT = 60
const POOL_PAGE = 200

export type PoolEntry = {
  applicationId: string
  candidateId: string
  name: string
  city: string | null
  openingId: string
  openingTitle: string
  stage: string
  stageName: string
  score: number | null
  summary: string | null
  reason: string | null
  kept: 'late_stage' | 'high_score'
  at: string
}

type OpenOpening = Opening & { draft: OpeningDraft }

const fold = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

const titleOf = (opening: Opening) => opening.draft?.title ?? opening.title

export function lateStageIndex(opening: Opening): number {
  const assessment = opening.stages.findIndex((stage) => stage.key === 'assessment')
  return (assessment === -1 ? 0 : assessment) + 2
}

export function keptFor(opening: Opening, application: Application): PoolEntry['kept'] | null {
  if (application.status !== 'rejected' && application.status !== 'withdrawn') return null
  if (!application.contactConsentAt) return null
  const reached = opening.stages.findIndex(
    (stage) => stage.key === (application.rejectedStage ?? application.stage),
  )
  if (reached >= lateStageIndex(opening)) return 'late_stage'
  if (application.score !== null && application.score >= POOL_MIN_SCORE) return 'high_score'
  return null
}

export function monthsBetween(start: string, today: Date): number {
  return Math.max(0, Math.floor((today.getTime() - new Date(`${start}T00:00:00Z`).getTime()) / (30.44 * DAY)))
}

export type InternalMatchDeps = {
  store: InternalMatchStore
  sourcing: SourcingService | null
  signals?: InternalSignals
  direct?: SlackDirect | null
}

export class InternalMatchService {
  private signals: InternalSignals
  private direct: SlackDirect | null

  constructor(
    private readonly ctx: RecruitingContext,
    private readonly deps: InternalMatchDeps,
  ) {
    this.signals = deps.signals ?? noSignals
    this.direct = deps.direct ?? null
  }

  currentSignals(): InternalSignals {
    return this.signals
  }

  connect(input: { signals?: InternalSignals; direct?: SlackDirect | null }): void {
    if (input.signals) this.signals = input.signals
    if (input.direct !== undefined) this.direct = input.direct
  }

  private requirePeople(viewer: Viewer): void {
    if (!isPeopleTeam(viewer))
      throw new RecruitingError('forbidden', 'only the people team sees internal matches')
  }

  private async eligiblePeople(opening: Opening): Promise<Person[]> {
    const today = this.ctx.now()
    const cutoff = new Date(today.getTime() - MIN_TENURE_DAYS * DAY).toISOString().slice(0, 10)
    const skip = new Set([
      opening.hiringManagerId,
      opening.requestedBy,
      ...(await this.deps.store.known(opening.id)),
    ])
    const people = (await this.ctx.deps.core.listPeople()).filter(
      (person) =>
        person.status === 'active' &&
        !skip.has(person.id) &&
        person.startDate !== null &&
        person.startDate <= cutoff,
    )
    const eligible: Person[] = []
    for (const person of people) {
      if (await this.signals.inProbation(person.id)) continue
      const review = await this.signals.lastReview(person.id)
      if (review?.performance === 'below') continue
      eligible.push(person)
    }
    return eligible
  }

  async matchOpening(opening: Opening): Promise<number> {
    if (opening.status !== 'open' || !opening.draft) return 0
    const open = opening as OpenOpening
    const { core, gateway, actions } = this.ctx.deps
    const [people, positions, teams] = await Promise.all([
      this.eligiblePeople(open),
      core.listPositions(),
      core.listTeams(),
    ])
    const positionOf = new Map(positions.map((position) => [position.id, position]))
    const teamOf = new Map(teams.map((team) => [team.id, team.name]))
    const today = this.ctx.now()
    const candidates: (InternalCandidate & { person: Person })[] = []
    for (const person of people.slice(0, MAX_PEOPLE_IN_PROMPT)) {
      const position = person.positionId ? positionOf.get(person.positionId) : undefined
      candidates.push({
        ref: `p${candidates.length + 1}`,
        person,
        position: position ? positionWithSeniority(person, position) : null,
        team: person.teamId ? (teamOf.get(person.teamId) ?? null) : null,
        tenureMonths: monthsBetween(person.startDate as string, today),
        review: await this.signals.lastReview(person.id),
        aims: await this.signals.aims(person.id),
      })
    }
    let created = 0
    if (candidates.length > 0) {
      const output = await runAgentStep(gateway, actions, {
        agent: AGENT,
        action: 'internal_match',
        subjectRef: `opening:${open.id}`,
        recordedInput: { openingId: open.id, people: candidates.length },
        recordedOutput: (result) => ({ picks: result.picks.length }),
        call: {
          feature: 'recruiting.internal_match',
          system: internalMatchSystem(),
          prompt: internalMatchPrompt({
            draft: open.draft,
            team: open.teamName,
            people: candidates.map(({ person: _person, ...candidate }) => candidate),
          }),
          schema: internalMatchOutputSchema,
          effort: 'medium',
        },
      })
      const byRef = new Map(candidates.map((candidate) => [candidate.ref, candidate.person]))
      const seen = new Set<string>()
      for (const pick of output.picks.slice(0, MAX_INTERNAL_PICKS)) {
        const person = byRef.get(pick.ref)
        if (!person || seen.has(person.id)) continue
        const texts = [pick.why, pick.message, pick.leaderNote, ...pick.evidence.map((item) => item.text)]
        if (protectedTermsIn(texts).length > 0) continue
        seen.add(person.id)
        const row = await this.deps.store.create({
          openingId: open.id,
          personId: person.id,
          leaderId: person.leaderId,
          reasons: { why: pick.why, evidence: pick.evidence },
          message: pick.message,
          leaderNote: person.leaderId ? pick.leaderNote : null,
        })
        if (row) created++
      }
    }
    await this.deps.store.markChecked(open.id, 'matched', this.ctx.now())
    return created
  }

  async pool(exceptOpeningId: string | null = null): Promise<PoolEntry[]> {
    const { store } = this.ctx.deps
    const since = this.ctx.now().getTime() - POOL_WINDOW_DAYS * DAY
    const openings = await store.listOpenings()
    const busy = new Set<string>()
    const latest = new Map<string, PoolEntry>()
    for (const opening of openings) {
      const applications = await store.listApplications({ openingId: opening.id })
      for (const application of applications) {
        if (application.status === 'active' || application.status === 'hired') {
          busy.add(application.candidateId)
          continue
        }
        if (opening.id === exceptOpeningId) {
          busy.add(application.candidateId)
          continue
        }
        if (new Date(application.updatedAt).getTime() < since) continue
        const kept = keptFor(opening, application)
        if (!kept) continue
        const entry = this.entryOf(opening, application, kept)
        const previous = latest.get(application.candidateId)
        if (!previous || previous.at < entry.at) latest.set(application.candidateId, entry)
      }
    }
    return [...latest.values()]
      .filter((entry) => !busy.has(entry.candidateId))
      .sort((a, b) => b.at.localeCompare(a.at))
  }

  private entryOf(
    opening: Opening,
    application: Application & { candidate: Candidate },
    kept: PoolEntry['kept'],
  ): PoolEntry {
    const stageKey = application.rejectedStage ?? application.stage
    return {
      applicationId: application.id,
      candidateId: application.candidateId,
      name: application.candidate.name,
      city: application.candidate.city,
      openingId: opening.id,
      openingTitle: titleOf(opening),
      stage: stageKey,
      stageName: opening.stages.find((stage) => stage.key === stageKey)?.name ?? stageKey,
      score: application.score,
      summary: application.screening?.summary ?? null,
      reason: application.rejectionReason,
      kept,
      at: application.updatedAt,
    }
  }

  async poolOpening(opening: Opening): Promise<number> {
    const sourcing = this.deps.sourcing
    if (!sourcing || opening.status !== 'open' || !opening.draft) return 0
    const open = opening as OpenOpening
    const entries = (await this.pool(open.id)).slice(0, MAX_POOL_IN_PROMPT)
    let created = 0
    if (entries.length > 0) {
      const refs: (PoolEntryForPrompt & { entry: PoolEntry })[] = entries.map((entry, index) => ({
        ref: `c${index + 1}`,
        entry,
        opening: entry.openingTitle,
        stage: entry.stageName,
        score: entry.score,
        summary: entry.summary,
        reason: entry.reason,
      }))
      const output = await runAgentStep(this.ctx.deps.gateway, this.ctx.deps.actions, {
        agent: AGENT,
        action: 'talent_pool_pick',
        subjectRef: `opening:${open.id}`,
        recordedInput: { openingId: open.id, pool: refs.length },
        recordedOutput: (result) => ({ picks: result.picks.length }),
        call: {
          feature: 'recruiting.talent_pool',
          system: poolPickSystem(),
          prompt: poolPickPrompt({
            draft: open.draft,
            team: open.teamName,
            pool: refs.map(({ entry: _entry, ...rest }) => rest),
          }),
          schema: poolPickOutputSchema,
          effort: 'low',
        },
      })
      const byRef = new Map(refs.map((ref) => [ref.ref, ref.entry]))
      for (const pick of output.picks.slice(0, MAX_POOL_PICKS)) {
        const entry = byRef.get(pick.ref)
        if (!entry || protectedTermsIn([pick.why]).length > 0) continue
        if (await this.addFromPool(open, entry, pick.why, null)) created++
      }
    }
    await this.deps.store.markChecked(open.id, 'pooled', this.ctx.now())
    return created
  }

  private async addFromPool(opening: Opening, entry: PoolEntry, why: string, addedBy: string | null) {
    const sourcing = this.deps.sourcing
    if (!sourcing) return undefined
    const email = await this.ctx.deps.store.readCandidateEmail(agentReader('talent_pool'), entry.candidateId)
    if (!email) return undefined
    return sourcing.addPastCandidate(
      opening,
      {
        name: entry.name,
        city: entry.city,
        email,
        openingTitle: entry.openingTitle,
        stage: entry.stageName,
        why,
      },
      addedBy,
    )
  }

  async tick(): Promise<void> {
    for (const opening of await this.ctx.deps.store.listOpenings({ status: 'open' })) {
      const checks = await this.deps.store.checks(opening.id)
      if (!checks.matchedAt) await this.matchOpening(opening).catch(logFailure('internal match', opening.id))
      if (!checks.pooledAt && this.deps.sourcing && !this.deps.sourcing.locked)
        await this.poolOpening(opening).catch(logFailure('talent pool', opening.id))
    }
  }

  private async view(
    match: OpenedMatch,
    people: Map<string, Person>,
    labels: (person: Person) => {
      position: string | null
      team: string | null
    },
  ) {
    const person = people.get(match.personId)
    const leader = match.leaderId ? people.get(match.leaderId) : undefined
    const decidedBy = match.decidedBy ? people.get(match.decidedBy) : undefined
    const name = (who: Person) => who.preferredName ?? who.name
    return {
      id: match.id,
      status: match.status,
      person: person
        ? {
            id: person.id,
            name: name(person),
            ...labels(person),
            tenureMonths: person.startDate ? monthsBetween(person.startDate, this.ctx.now()) : null,
          }
        : null,
      leader: leader ? { id: leader.id, name: name(leader) } : null,
      why: match.reasons.why,
      evidence: match.reasons.evidence,
      message: match.message,
      leaderNote: match.leaderNote,
      aiWritten: { message: !match.messageEdited, leaderNote: !match.noteEdited },
      sentVia: match.sentVia,
      leaderTold: match.leaderTold,
      decidedBy: decidedBy ? name(decidedBy) : null,
      decidedAt: match.decidedAt,
      proposedAt: match.proposedAt,
    }
  }

  async list(viewer: Viewer, openingId: string) {
    this.requirePeople(viewer)
    const opening = await this.ctx.requireOpening(viewer, openingId)
    const { core } = this.ctx.deps
    const [rows, checks, people, positions, teams] = await Promise.all([
      this.deps.store.ofOpening(opening.id),
      this.deps.store.checks(opening.id),
      core.listPeople(),
      core.listPositions(),
      core.listTeams(),
    ])
    const byId = new Map(people.map((person) => [person.id, person]))
    const positionOf = new Map(positions.map((position) => [position.id, position.title]))
    const teamOf = new Map(teams.map((team) => [team.id, team.name]))
    const labels = (person: Person) => ({
      position: person.positionId ? (positionOf.get(person.positionId) ?? null) : null,
      team: person.teamId ? (teamOf.get(person.teamId) ?? null) : null,
    })
    const reader = viewerReader(viewer, 'internal_match')
    const visible = rows.filter((row) => row.status !== 'dismissed')
    const matches = await Promise.all(
      visible.map(async (row) => this.view(await this.deps.store.open(reader, row), byId, labels)),
    )
    return {
      checkedAt: checks.matchedAt,
      canSend: this.direct !== null,
      minTenureMonths: Math.round(MIN_TENURE_DAYS / 30.44),
      matches,
    }
  }

  private async requireMatch(viewer: Viewer, id: string) {
    this.requirePeople(viewer)
    const row = await this.deps.store.get(id)
    if (!row) throw new RecruitingError('not_found', 'internal match not found')
    const opening = await this.ctx.requireOpening(viewer, row.openingId)
    return { row, opening }
  }

  async recheck(viewer: Viewer, openingId: string) {
    this.requirePeople(viewer)
    const opening = await this.ctx.requireOpening(viewer, openingId)
    if (opening.status !== 'open') throw new RecruitingError('invalid_state', 'the opening is not open')
    await this.deps.store.dropProposed(opening.id)
    await this.matchOpening(opening)
    return this.list(viewer, opening.id)
  }

  async edit(viewer: Viewer, id: string, raw: unknown) {
    const { row, opening } = await this.requireMatch(viewer, id)
    const input = editInputSchema.parse(raw)
    if (!(await this.deps.store.edit(row, input))) {
      throw new RecruitingError('invalid_state', 'this invitation was already decided')
    }
    return this.list(viewer, opening.id)
  }

  async dismiss(viewer: Viewer, id: string) {
    const { row, opening } = await this.requireMatch(viewer, id)
    if (
      !(await this.deps.store.setStatus(row.id, 'proposed', 'dismissed', viewer.personId, this.ctx.now()))
    ) {
      throw new RecruitingError('invalid_state', 'this invitation was already decided')
    }
    return this.list(viewer, opening.id)
  }

  async restore(viewer: Viewer, id: string) {
    const { row, opening } = await this.requireMatch(viewer, id)
    if (!(await this.deps.store.setStatus(row.id, 'dismissed', 'proposed', null, null))) {
      throw new RecruitingError('invalid_state', 'this invitation is not dismissed')
    }
    return this.list(viewer, opening.id)
  }

  async invite(viewer: Viewer, id: string, raw: unknown) {
    const { row, opening } = await this.requireMatch(viewer, id)
    const input = inviteInputSchema.parse(raw)
    const leaderNote = row.leaderId ? input.leaderNote : null
    const invited = await this.deps.store.invite(row, {
      message: input.message,
      leaderNote,
      by: viewer.personId,
      at: this.ctx.now(),
    })
    if (!invited) throw new RecruitingError('invalid_state', 'this invitation was already decided')
    const delivered = await this.deliver(
      opening,
      row.personId,
      row.leaderId,
      input.message,
      leaderNote,
    ).catch((error) => {
      logFailure('internal invite', row.id)(error)
      return { sentVia: 'by_hand' as const, leaderTold: false }
    })
    await this.deps.store.delivered(row.id, delivered.sentVia, delivered.leaderTold)
    return this.list(viewer, opening.id)
  }

  private async deliver(
    opening: Opening,
    personId: string,
    leaderId: string | null,
    message: string,
    leaderNote: string | null,
  ): Promise<{ sentVia: 'slack' | 'by_hand'; leaderTold: boolean }> {
    const direct = this.direct
    if (!direct) return { sentVia: 'by_hand', leaderTold: false }
    const { core } = this.ctx.deps
    const person = await core.getPerson(personId)
    if (!person) return { sentVia: 'by_hand', leaderTold: false }
    const personName = person.preferredName ?? person.name
    let leaderTold = false
    if (leaderNote && leaderId) {
      const leader = await core.getPerson(leaderId)
      const leaderUser = leader ? await direct.userByEmail(leader.workEmail.toLowerCase()) : null
      if (!leader || !leaderUser) return { sentVia: 'by_hand', leaderTold: false }
      await direct.direct(leaderUser, {
        text: `Oi, ${firstName(leader.preferredName ?? leader.name)}! Sobre ${personName} e a vaga ${titleOf(opening)}:\n\n${leaderNote}`,
      })
      leaderTold = true
    }
    const user = await direct.userByEmail(person.workEmail.toLowerCase())
    if (!user) return { sentVia: 'by_hand', leaderTold }
    await direct.direct(user, { text: `Oi, ${firstName(personName)}! ${message}` })
    return { sentVia: 'slack', leaderTold }
  }

  async talentPool(viewer: Viewer, query: string | undefined) {
    this.requirePeople(viewer)
    const needle = query ? fold(query.trim()) : ''
    const entries = (await this.pool()).filter(
      (entry) =>
        !needle ||
        fold(
          [entry.name, entry.city ?? '', entry.openingTitle, entry.stageName, entry.summary ?? ''].join(' '),
        ).includes(needle),
    )
    const openings = (await this.ctx.deps.store.listOpenings({ status: 'open' })).map((opening) => ({
      id: opening.id,
      title: titleOf(opening),
    }))
    return {
      windowMonths: Math.round(POOL_WINDOW_DAYS / 30.44),
      minScore: POOL_MIN_SCORE,
      canPropose: this.deps.sourcing !== null,
      openings,
      entries: entries.slice(0, POOL_PAGE).map((entry) => ({
        applicationId: entry.applicationId,
        name: entry.name,
        city: entry.city,
        openingTitle: entry.openingTitle,
        stageName: entry.stageName,
        score: entry.score,
        summary: entry.summary,
        kept: entry.kept,
        at: entry.at,
      })),
      total: entries.length,
    }
  }

  async propose(viewer: Viewer, applicationId: string, raw: unknown) {
    this.requirePeople(viewer)
    const { openingId } = proposeInputSchema.parse(raw)
    const opening = await this.ctx.requireOpening(viewer, openingId)
    if (opening.status !== 'open') throw new RecruitingError('invalid_state', 'the opening is not open')
    if (!this.deps.sourcing) throw new RecruitingError('invalid_state', 'sourcing is not configured')
    const entry = (await this.pool(opening.id)).find((item) => item.applicationId === applicationId)
    if (!entry) throw new RecruitingError('not_found', 'this person is not in the talent pool')
    const why =
      entry.kept === 'late_stage'
        ? `Foi até a etapa ${entry.stageName} em ${entry.openingTitle}. Gente escolheu no banco de talentos.`
        : `Saiu bem na triagem de ${entry.openingTitle}. Gente escolheu no banco de talentos.`
    const prospect = await this.addFromPool(opening, entry, why, viewer.personId)
    if (!prospect)
      throw new RecruitingError('duplicate', 'this person was already proposed or asked not to be contacted')
    return { prospectId: prospect.id, openingId: opening.id }
  }
}
