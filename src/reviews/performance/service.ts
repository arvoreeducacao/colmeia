import { randomUUID } from 'node:crypto'
import type { AgentActionLog } from '../../agents/actions.js'
import { type ModelGateway, ModelGatewayError } from '../../agents/gateway.js'
import type { ReviewEvidence } from '../../conversations/service.js'
import { isLeaderOf, type ReportingLines } from '../../core/org.js'
import { canReadAssessment, canReadConversation } from '../../core/policy.js'
import type { CoreStore } from '../../core/store.js'
import type { Person, Viewer } from '../../core/types.js'
import { localDate } from '../../flows/engine.js'
import type { Reader } from '../../security/audit.js'
import type { FieldVault, SealedRef } from '../../security/vault.js'
import type { SlackDirect } from '../../slack/web-api.js'
import { daysBetween } from '../probation/model.js'
import type { HiringSource } from '../probation/service.js'
import { type CalibrationInput, chaseKind, proposeDates, suggestCalibration } from './agent.js'
import { AGENT, draftReview } from './drafter.js'
import {
  type Cell,
  contentSchema,
  cycleInputSchema,
  type Draft,
  type EvidenceItem,
  emptyContent,
  type Placement,
  placementInputSchema,
  placementOf,
  type ReviewContent,
  type ReviewModel,
  sameKeys,
  shortDate,
  starterModel,
} from './model.js'
import type { CycleRow, NewReview, PerformanceStore, ReviewRow } from './store.js'

export const reviewScopes = ['all', 'team'] as const
export type ReviewScope = (typeof reviewScopes)[number]

export type PerformanceErrorCode = 'not_found' | 'forbidden' | 'invalid_state' | 'invalid_input'

export class PerformanceError extends Error {
  constructor(
    readonly code: PerformanceErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'PerformanceError'
  }
}

export type ReviewEvidenceSource = {
  reviewEvidenceOf(reader: Reader, personId: string, from: string, to: string): Promise<ReviewEvidence>
  participantsOf(conversationIds: readonly string[]): Promise<Map<string, string[]>>
}

export type PerformanceDeps = {
  store: PerformanceStore
  core: CoreStore
  vault: FieldVault
  gateway: ModelGateway
  actions: AgentActionLog
  evidence: ReviewEvidenceSource
  hiring: HiringSource
  inProbation(personId: string): Promise<boolean>
  slack?: { direct: SlackDirect } | null
  baseUrl: string
  now?: () => Date
  timeZone?: string
}

const DRAFT_FIELD = 'performance_review_draft'
const CONTENT_FIELD = 'performance_review_content'
const PLACEMENT_FIELD = 'performance_review_placement'
const SELF_DRAFT_FIELD = 'performance_self_review_draft'
const SELF_CONTENT_FIELD = 'performance_self_review_content'
const MAX_DRAFT_ATTEMPTS = 3
const NEW_PERSON_DAYS = 365
const reviewedStatuses = new Set<Person['status']>(['onboarding', 'active', 'on_leave'])

const shortError = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 300)

const brief = (person: Person | undefined) =>
  person ? { id: person.id, name: person.name, preferredName: person.preferredName } : null

const contentOf = (draft: Draft): ReviewContent => ({
  criteria: draft.criteria.map(({ key, level, text }) => ({ key, level, text })),
  strongest: draft.strongest,
  toDevelop: draft.toDevelop,
})

const hasUnsupportedLevel = (draft: Draft) =>
  draft.criteria.some((criterion) => criterion.level !== null && criterion.evidence.length === 0)

const firstName = (person: Person) =>
  (person.preferredName ?? person.name).trim().split(/\s+/)[0] ?? person.name

export class PerformanceService {
  private readonly now: () => Date
  private readonly timeZone: string
  private ticking: Promise<void> | null = null
  private swept = false
  private ticker: NodeJS.Timeout | null = null

  constructor(private readonly deps: PerformanceDeps) {
    this.now = deps.now ?? (() => new Date())
    this.timeZone = deps.timeZone ?? 'America/Sao_Paulo'
  }

  today(): string {
    return localDate(this.now(), this.timeZone)
  }

  private ref(review: Pick<ReviewRow, 'id' | 'personId'>, field: string): SealedRef {
    return { subject: { kind: 'person', id: review.personId }, field, tier: 'development', scope: review.id }
  }

  private async openJson<T>(reader: Reader, review: ReviewRow, field: string, sealed: string | null) {
    if (!sealed) return null
    const value = await this.deps.vault.readOne(reader, { ...this.ref(review, field), sealed })
    return value ? (JSON.parse(value) as T) : null
  }

  private requirePeopleTeam(viewer: Viewer): void {
    if (!viewer.roles.includes('people_team'))
      throw new PerformanceError('forbidden', 'only the people team does this')
  }

  private async requireCycle(id: string): Promise<CycleRow> {
    const cycle = await this.deps.store.cycle(id)
    if (!cycle) throw new PerformanceError('not_found', 'cycle not found')
    return cycle
  }

  private cycleView(cycle: CycleRow) {
    return {
      id: cycle.id,
      name: cycle.name,
      periodStart: cycle.periodStart,
      periodEnd: cycle.periodEnd,
      signBy: cycle.signBy,
      calibrationOn: cycle.calibrationOn,
      conversationsBy: cycle.conversationsBy,
      minTenureDays: cycle.minTenureDays,
      selfReview: cycle.selfReview,
      model: cycle.model,
      status: cycle.status,
      openedAt: cycle.openedAt,
      closedAt: cycle.closedAt,
    }
  }

  starterModel(): ReviewModel {
    return starterModel
  }

  async proposal(viewer: Viewer) {
    this.requirePeopleTeam(viewer)
    const cycles = await this.deps.store.cycles()
    if (cycles.some((cycle) => cycle.status !== 'closed')) return null
    const last = cycles.reduce<CycleRow | null>(
      (latest, cycle) => (!latest || cycle.periodEnd > latest.periodEnd ? cycle : latest),
      null,
    )
    const dates = proposeDates(this.today(), last?.periodEnd ?? null)
    const minTenureDays = last?.minTenureDays ?? 90
    const reviews = await this.participants({ periodEnd: dates.periodEnd, minTenureDays, selfReview: true })
    const excluded = reviews.filter((review) => review.status === 'excluded')
    const count = (reason: string) => excluded.filter((review) => review.excludedReason === reason).length
    return {
      ...dates,
      minTenureDays,
      selfReview: true,
      model: last?.model ?? starterModel,
      basedOn: last ? { id: last.id, name: last.name } : null,
      preview: {
        inCycle: reviews.length - excluded.length,
        reviewers: new Set(
          reviews.flatMap((review) =>
            review.status !== 'excluded' && review.reviewerId ? [review.reviewerId] : [],
          ),
        ).size,
        excluded: { too_new: count('too_new'), probation: count('probation'), no_leader: count('no_leader') },
      },
    }
  }

  async createCycle(viewer: Viewer, raw: unknown) {
    this.requirePeopleTeam(viewer)
    const input = cycleInputSchema.parse(raw)
    const cycle = await this.deps.store.createCycle(
      randomUUID(),
      { ...input, model: input.model ?? starterModel },
      viewer.personId,
    )
    return this.cycleView(cycle)
  }

  async updateCycle(viewer: Viewer, id: string, raw: unknown) {
    this.requirePeopleTeam(viewer)
    const input = cycleInputSchema.parse(raw)
    const current = await this.requireCycle(id)
    const cycle = await this.deps.store.updateCycle(id, { ...input, model: input.model ?? current.model })
    if (!cycle) throw new PerformanceError('invalid_state', 'only a cycle that is not open changes')
    return this.cycleView(cycle)
  }

  private async participants(
    cycle: Pick<CycleRow, 'periodEnd' | 'minTenureDays' | 'selfReview'>,
  ): Promise<NewReview[]> {
    const people = await this.deps.core.listPeople()
    const latestStart = new Date(`${cycle.periodEnd}T00:00:00Z`)
    latestStart.setUTCDate(latestStart.getUTCDate() - cycle.minTenureDays)
    const cutoff = latestStart.toISOString().slice(0, 10)
    const reviews: NewReview[] = []
    for (const person of people) {
      if (!reviewedStatuses.has(person.status)) continue
      if (person.startDate && person.startDate > cycle.periodEnd) continue
      const base = { id: randomUUID(), personId: person.id, reviewerId: person.leaderId, selfStatus: null }
      if (!person.leaderId) {
        reviews.push({ ...base, status: 'excluded', excludedReason: 'no_leader' })
      } else if (!person.startDate || person.startDate > cutoff) {
        reviews.push({ ...base, status: 'excluded', excludedReason: 'too_new' })
      } else if (await this.deps.inProbation(person.id)) {
        reviews.push({ ...base, status: 'excluded', excludedReason: 'probation' })
      } else {
        reviews.push({
          ...base,
          status: 'drafting',
          excludedReason: null,
          selfStatus: cycle.selfReview ? 'drafting' : null,
        })
      }
    }
    return reviews
  }

  async openCycle(viewer: Viewer, id: string) {
    this.requirePeopleTeam(viewer)
    const cycle = await this.requireCycle(id)
    if (cycle.status !== 'draft') throw new PerformanceError('invalid_state', 'the cycle is already open')
    if (!(await this.deps.store.openCycle(id, await this.participants(cycle)))) {
      throw new PerformanceError('invalid_state', 'the cycle is already open')
    }
    this.tickSoon()
    return this.cycle(viewer, id)
  }

  async closeCycle(viewer: Viewer, id: string) {
    this.requirePeopleTeam(viewer)
    await this.requireCycle(id)
    if (!(await this.deps.store.closeCycle(id)))
      throw new PerformanceError('invalid_state', 'the cycle is not open')
    return this.cycle(viewer, id)
  }

  private canRead(viewer: Viewer, review: ReviewRow, lines: ReportingLines): boolean {
    return review.reviewerId === viewer.personId || canReadAssessment(viewer, review.personId, lines)
  }

  private canEdit(viewer: Viewer, review: ReviewRow, lines: ReportingLines): boolean {
    if (review.personId === viewer.personId) return false
    return review.reviewerId === viewer.personId || isLeaderOf(viewer.personId, review.personId, lines)
  }

  private inScope(viewer: Viewer, review: ReviewRow, lines: ReportingLines, scope: ReviewScope): boolean {
    return scope === 'team' ? this.canEdit(viewer, review, lines) : this.canRead(viewer, review, lines)
  }

  async cycles(viewer: Viewer, scope: ReviewScope = 'all') {
    const cycles = await this.deps.store.cycles()
    if (scope === 'all' && viewer.roles.includes('people_team'))
      return cycles.map((cycle) => this.cycleView(cycle))
    const lines = await this.deps.core.reportingLines()
    const reviews = await this.deps.store.reviewsOf(cycles.map((cycle) => cycle.id))
    return cycles
      .filter((cycle) =>
        reviews.some(
          (review) =>
            review.cycleId === cycle.id &&
            review.status !== 'excluded' &&
            this.inScope(viewer, review, lines, scope),
        ),
      )
      .map((cycle) => this.cycleView(cycle))
  }

  private async context() {
    const [people, positions, teams, lines] = await Promise.all([
      this.deps.core.listPeople(),
      this.deps.core.listPositions(),
      this.deps.core.listTeams(),
      this.deps.core.reportingLines(),
    ])
    return {
      byId: new Map(people.map((person) => [person.id, person])),
      positions: new Map(positions.map((position) => [position.id, position.title])),
      teams: new Map(teams.map((team) => [team.id, team.name])),
      lines,
    }
  }

  private personView(person: Person | undefined, ctx: Awaited<ReturnType<PerformanceService['context']>>) {
    if (!person) return null
    return {
      ...brief(person),
      positionTitle: person.positionId ? (ctx.positions.get(person.positionId) ?? null) : null,
      teamName: person.teamId ? (ctx.teams.get(person.teamId) ?? null) : null,
      startDate: person.startDate,
    }
  }

  private finalCell(placement: Placement | null): Cell | null {
    return placement?.calibrated ?? placement?.proposed ?? null
  }

  async cycle(viewer: Viewer, id: string, scope: ReviewScope = 'all') {
    const cycle = await this.requireCycle(id)
    const ctx = await this.context()
    const reviews = (await this.deps.store.reviewsOf([id])).filter((review) =>
      this.inScope(viewer, review, ctx.lines, scope),
    )
    const followsAll = scope === 'all' && viewer.roles.includes('people_team')
    if (!followsAll && reviews.length === 0) throw new PerformanceError('not_found', 'cycle not found')
    const reader: Reader = { personId: viewer.personId, purpose: 'performance_cycle' }
    const rows = await Promise.all(
      reviews.map(async (review) => {
        const placement = await this.openJson<Placement>(reader, review, PLACEMENT_FIELD, review.placement)
        return {
          id: review.id,
          person: this.personView(ctx.byId.get(review.personId), ctx),
          reviewer: brief(review.reviewerId ? ctx.byId.get(review.reviewerId) : undefined),
          status: review.status,
          excludedReason: review.excludedReason,
          placement: this.finalCell(placement),
          proposed: placement?.proposed ?? null,
          calibrated: placement?.calibrated ?? null,
          signedAt: review.signedAt,
          closedAt: review.closedAt,
          selfStatus: review.selfStatus,
        }
      }),
    )
    const counted = rows.filter((row) => row.status !== 'excluded')
    const late =
      cycle.status === 'open' && this.today() > cycle.signBy && followsAll
        ? [
            ...new Set(
              counted.flatMap((row) => (row.status === 'to_sign' && row.reviewer ? [row.reviewer.id] : [])),
            ),
          ]
            .map((reviewerId) => ({
              reviewer: brief(ctx.byId.get(reviewerId)),
              toSign: counted.filter((row) => row.status === 'to_sign' && row.reviewer?.id === reviewerId)
                .length,
            }))
            .filter((item) => item.reviewer !== null)
        : []
    return {
      ...this.cycleView(cycle),
      late,
      counts: {
        inCycle: counted.length,
        drafting: counted.filter((row) => row.status === 'drafting').length,
        toSign: counted.filter((row) => row.status === 'to_sign').length,
        signed: counted.filter((row) => row.status === 'signed').length,
        closed: counted.filter((row) => row.status === 'closed').length,
        excluded: rows.length - counted.length,
        selfToSign: counted.filter((row) => row.selfStatus === 'to_sign').length,
        selfSigned: counted.filter((row) => row.selfStatus === 'signed').length,
      },
      reviews: rows,
    }
  }

  private async requireReview(viewer: Viewer, id: string, purpose: string) {
    const review = await this.deps.store.review(id)
    if (!review) throw new PerformanceError('not_found', 'review not found')
    const lines = await this.deps.core.reportingLines()
    if (!this.canRead(viewer, review, lines)) {
      await this.deps.vault.denied(
        { personId: viewer.personId, purpose },
        { subject: { kind: 'person', id: review.personId }, field: CONTENT_FIELD, tier: 'development' },
      )
      throw new PerformanceError('forbidden', 'the viewer does not read this review')
    }
    const cycle = await this.requireCycle(review.cycleId)
    return { review, cycle, lines }
  }

  private async visibleEvidence(viewer: Viewer, draft: Draft | null): Promise<Draft | null> {
    if (!draft) return null
    const ids = [
      ...new Set(
        draft.criteria.flatMap((criterion) =>
          criterion.evidence.flatMap((item) => (item.conversationId ? [item.conversationId] : [])),
        ),
      ),
    ]
    const participants = await this.deps.evidence.participantsOf(ids)
    const visible = (item: EvidenceItem): EvidenceItem =>
      item.quote &&
      item.conversationId &&
      canReadConversation(viewer, participants.get(item.conversationId) ?? [])
        ? item
        : { ...item, quote: null }
    return {
      ...draft,
      criteria: draft.criteria.map((criterion) => ({
        ...criterion,
        evidence: criterion.evidence.map(visible),
      })),
    }
  }

  async review(viewer: Viewer, id: string) {
    const { review, cycle, lines } = await this.requireReview(viewer, id, 'performance_review')
    const ctx = await this.context()
    const reader: Reader = { personId: viewer.personId, purpose: 'performance_review' }
    const [draft, content, placement] = await Promise.all([
      this.openJson<Draft>(reader, review, DRAFT_FIELD, review.draft),
      this.openJson<ReviewContent>(reader, review, CONTENT_FIELD, review.content),
      this.openJson<Placement>(reader, review, PLACEMENT_FIELD, review.placement),
    ])
    const open = cycle.status === 'open'
    const peopleTeam = viewer.roles.includes('people_team')
    const editor = this.canEdit(viewer, review, lines)
    const selfContent =
      review.selfStatus === 'signed' && review.personId !== viewer.personId
        ? await this.openJson<ReviewContent>(reader, review, SELF_CONTENT_FIELD, review.selfContent)
        : null
    return {
      id: review.id,
      cycle: this.cycleView(cycle),
      person: this.personView(ctx.byId.get(review.personId), ctx),
      reviewer: brief(review.reviewerId ? ctx.byId.get(review.reviewerId) : undefined),
      status: review.status,
      excludedReason: review.excludedReason,
      suggestion: await this.visibleEvidence(viewer, draft),
      content,
      placement: { proposed: placement?.proposed ?? null, calibrated: placement?.calibrated ?? null },
      draftedAt: review.draftedAt,
      signedBy: brief(review.signedBy ? ctx.byId.get(review.signedBy) : undefined),
      signedAt: review.signedAt,
      calibratedBy: brief(review.calibratedBy ? ctx.byId.get(review.calibratedBy) : undefined),
      calibratedAt: review.calibratedAt,
      closedAt: review.closedAt,
      selfStatus: review.selfStatus,
      selfReview: selfContent ? { content: selfContent, signedAt: review.selfSignedAt } : null,
      canEdit: open && editor && review.status === 'to_sign',
      canSign: open && editor && review.status === 'to_sign',
      canCalibrate: open && peopleTeam && review.status === 'signed',
      canClose: open && peopleTeam && review.status === 'signed',
    }
  }

  private async requireEditor(viewer: Viewer, id: string) {
    const found = await this.requireReview(viewer, id, 'performance_review_edit')
    if (!this.canEdit(viewer, found.review, found.lines))
      throw new PerformanceError('forbidden', 'only the leaders of the person edit the review')
    if (found.cycle.status !== 'open' || found.review.status !== 'to_sign')
      throw new PerformanceError('invalid_state', 'the review is not waiting for the leader')
    return found
  }

  async edit(viewer: Viewer, id: string, raw: unknown) {
    const content = contentSchema.parse(raw)
    const { review, cycle } = await this.requireEditor(viewer, id)
    if (!sameKeys(cycle.model, content))
      throw new PerformanceError('invalid_input', 'the review needs every criterion of the model once')
    const sealed = await this.deps.vault.seal(this.ref(review, CONTENT_FIELD), JSON.stringify(content))
    if (!(await this.deps.store.saveContent(review.id, sealed)))
      throw new PerformanceError('invalid_state', 'the review is not waiting for the leader')
    return this.review(viewer, id)
  }

  async sign(viewer: Viewer, id: string) {
    const { review, cycle } = await this.requireEditor(viewer, id)
    const content = await this.openJson<ReviewContent>(
      { personId: viewer.personId, purpose: 'performance_review_sign' },
      review,
      CONTENT_FIELD,
      review.content,
    )
    const proposed = content && sameKeys(cycle.model, content) ? placementOf(cycle.model, content) : null
    if (!content || !proposed || content.criteria.some((criterion) => criterion.level === null)) {
      throw new PerformanceError('invalid_input', 'every criterion needs a level before signing')
    }
    const placement: Placement = { proposed, calibrated: null }
    const sealed = await this.deps.vault.seal(this.ref(review, PLACEMENT_FIELD), JSON.stringify(placement))
    if (!(await this.deps.store.sign(review.id, sealed, viewer.personId)))
      throw new PerformanceError('invalid_state', 'the review is not waiting for the leader')
    await this.deps.core.appendEvent({
      personId: review.personId,
      type: 'review_signed',
      occurredAt: this.now().toISOString(),
      source: 'reviews',
      tier: 'development',
      summary: `Avaliação assinada · ${cycle.name}`,
      ref: `performance_review:${review.id}`,
    })
    return this.review(viewer, id)
  }

  private async requireCalibration(viewer: Viewer, id: string) {
    this.requirePeopleTeam(viewer)
    const found = await this.requireReview(viewer, id, 'performance_review_calibration')
    if (found.cycle.status !== 'open' || found.review.status !== 'signed')
      throw new PerformanceError('invalid_state', 'the review is not signed')
    return found
  }

  async calibrate(viewer: Viewer, id: string, raw: unknown) {
    const cell = placementInputSchema.parse(raw)
    const { review } = await this.requireCalibration(viewer, id)
    const reader: Reader = { personId: viewer.personId, purpose: 'performance_review_calibration' }
    const current = await this.openJson<Placement>(reader, review, PLACEMENT_FIELD, review.placement)
    const placement: Placement = { proposed: current?.proposed ?? null, calibrated: cell }
    const sealed = await this.deps.vault.seal(this.ref(review, PLACEMENT_FIELD), JSON.stringify(placement))
    if (!(await this.deps.store.calibrate(review.id, sealed, viewer.personId)))
      throw new PerformanceError('invalid_state', 'the review is not signed')
    return this.review(viewer, id)
  }

  async uncalibrate(viewer: Viewer, id: string) {
    const { review } = await this.requireCalibration(viewer, id)
    const reader: Reader = { personId: viewer.personId, purpose: 'performance_review_calibration' }
    const current = await this.openJson<Placement>(reader, review, PLACEMENT_FIELD, review.placement)
    const placement: Placement = { proposed: current?.proposed ?? null, calibrated: null }
    const sealed = await this.deps.vault.seal(this.ref(review, PLACEMENT_FIELD), JSON.stringify(placement))
    if (!(await this.deps.store.uncalibrate(review.id, sealed)))
      throw new PerformanceError('invalid_state', 'the review is not signed')
    return this.review(viewer, id)
  }

  async close(viewer: Viewer, id: string) {
    const { review } = await this.requireCalibration(viewer, id)
    if (!(await this.deps.store.close(review.id, viewer.personId)))
      throw new PerformanceError('invalid_state', 'the review is not signed')
    return this.review(viewer, id)
  }

  async lastSigned(personId: string) {
    const last = await this.openLastSigned({ agent: 'recruiting', purpose: 'internal_match' }, personId)
    if (!last) return null
    const { cycle, signedAt, performance, culture, strongest } = last
    return { cycle, signedAt, performance, culture, strongest }
  }

  lastSignedFor(viewer: Viewer, personId: string) {
    return this.openLastSigned({ personId: viewer.personId, purpose: 'hiring_comparison' }, personId)
  }

  private async openLastSigned(reader: Reader, personId: string) {
    const signed = (await this.signedRows(personId))[0]
    if (!signed) return null
    const [cycle, content, placement] = await Promise.all([
      this.requireCycle(signed.cycleId),
      this.openJson<ReviewContent>(reader, signed, CONTENT_FIELD, signed.content),
      this.openJson<Placement>(reader, signed, PLACEMENT_FIELD, signed.placement),
    ])
    const cell = this.finalCell(placement)
    return {
      cycle: cycle.name,
      signedAt: signed.signedAt,
      performance: cell?.performance ?? null,
      culture: cell?.culture ?? null,
      strongest: content?.strongest ?? '',
      toDevelop: content?.toDevelop ?? '',
      cycleId: cycle.id,
    }
  }

  private async signedRows(personId: string): Promise<ReviewRow[]> {
    return (await this.deps.store.ofPerson(personId))
      .filter((review) => review.status === 'signed' || review.status === 'closed')
      .sort((a, b) => (b.signedAt ?? '').localeCompare(a.signedAt ?? ''))
  }

  async signedStamp(personId: string): Promise<string[]> {
    return (await this.signedRows(personId)).map((review) => `${review.id}:${review.signedAt}`)
  }

  async signedReviews(reader: Reader, personId: string) {
    const signed = await this.signedRows(personId)
    return Promise.all(
      signed.map(async (review) => {
        const [cycle, content] = await Promise.all([
          this.requireCycle(review.cycleId),
          this.openJson<ReviewContent>(reader, review, CONTENT_FIELD, review.content),
        ])
        return {
          cycle: cycle.name,
          cycleId: cycle.id,
          signedAt: review.signedAt,
          criteria: (content?.criteria ?? []).map((criterion) => ({
            name: cycle.model.criteria.find((item) => item.key === criterion.key)?.name ?? criterion.key,
            level: criterion.level,
            text: criterion.text,
          })),
          strongest: content?.strongest ?? '',
          toDevelop: content?.toDevelop ?? '',
        }
      }),
    )
  }

  async mine(viewer: Viewer) {
    const reviews = (await this.deps.store.ofPerson(viewer.personId)).filter(
      (review) => review.status === 'closed',
    )
    const reader: Reader = { personId: viewer.personId, purpose: 'performance_review_mine' }
    return Promise.all(
      reviews.map(async (review) => {
        const cycle = await this.requireCycle(review.cycleId)
        const [draft, content] = await Promise.all([
          this.openJson<Draft>(reader, review, DRAFT_FIELD, review.draft),
          this.openJson<ReviewContent>(reader, review, CONTENT_FIELD, review.content),
        ])
        const evidence = await this.visibleEvidence(viewer, draft)
        return {
          id: review.id,
          cycle: {
            id: cycle.id,
            name: cycle.name,
            periodStart: cycle.periodStart,
            periodEnd: cycle.periodEnd,
          },
          criteria: cycle.model.criteria.map((criterion) => {
            const written = content?.criteria.find((candidate) => candidate.key === criterion.key)
            return {
              key: criterion.key,
              name: criterion.name,
              axis: criterion.axis,
              level: written?.level ?? null,
              text: written?.text ?? '',
              evidence:
                evidence?.criteria.find((candidate) => candidate.key === criterion.key)?.evidence ?? [],
            }
          }),
          strongest: content?.strongest ?? '',
          toDevelop: content?.toDevelop ?? '',
          closedAt: review.closedAt,
        }
      }),
    )
  }

  private async selfView(viewer: Viewer, review: ReviewRow, cycle: CycleRow) {
    const reader: Reader = { personId: viewer.personId, purpose: 'performance_self_review' }
    const [draft, content] = await Promise.all([
      this.openJson<Draft>(reader, review, SELF_DRAFT_FIELD, review.selfDraft),
      this.openJson<ReviewContent>(reader, review, SELF_CONTENT_FIELD, review.selfContent),
    ])
    return {
      id: review.id,
      cycle: this.cycleView(cycle),
      status: review.selfStatus,
      suggestion: await this.visibleEvidence(viewer, draft),
      content,
      draftedAt: review.selfDraftedAt,
      signedAt: review.selfSignedAt,
      canEdit: cycle.status === 'open' && review.selfStatus === 'to_sign',
    }
  }

  async selfReviews(viewer: Viewer) {
    const reviews = (await this.deps.store.ofPerson(viewer.personId)).filter(
      (review) => review.selfStatus === 'to_sign' || review.selfStatus === 'signed',
    )
    return Promise.all(
      reviews.map(async (review) => this.selfView(viewer, review, await this.requireCycle(review.cycleId))),
    )
  }

  private async requireOwnSelf(viewer: Viewer, id: string) {
    const review = await this.deps.store.review(id)
    if (!review) throw new PerformanceError('not_found', 'review not found')
    if (review.personId !== viewer.personId) {
      await this.deps.vault.denied(
        { personId: viewer.personId, purpose: 'performance_self_review' },
        { subject: { kind: 'person', id: review.personId }, field: SELF_CONTENT_FIELD, tier: 'development' },
      )
      throw new PerformanceError('forbidden', 'only the person writes their self review')
    }
    const cycle = await this.requireCycle(review.cycleId)
    if (cycle.status !== 'open' || review.selfStatus !== 'to_sign')
      throw new PerformanceError('invalid_state', 'the self review is not waiting for the person')
    return { review, cycle }
  }

  async editSelf(viewer: Viewer, id: string, raw: unknown) {
    const content = contentSchema.parse(raw)
    const { review, cycle } = await this.requireOwnSelf(viewer, id)
    if (!sameKeys(cycle.model, content))
      throw new PerformanceError('invalid_input', 'the self review needs every criterion of the model once')
    const sealed = await this.deps.vault.seal(this.ref(review, SELF_CONTENT_FIELD), JSON.stringify(content))
    if (!(await this.deps.store.saveSelfContent(review.id, sealed)))
      throw new PerformanceError('invalid_state', 'the self review is not waiting for the person')
    return this.selfView(viewer, (await this.deps.store.review(id)) as ReviewRow, cycle)
  }

  async signSelf(viewer: Viewer, id: string) {
    const { review, cycle } = await this.requireOwnSelf(viewer, id)
    const content = await this.openJson<ReviewContent>(
      { personId: viewer.personId, purpose: 'performance_self_review_sign' },
      review,
      SELF_CONTENT_FIELD,
      review.selfContent,
    )
    if (
      !content ||
      !sameKeys(cycle.model, content) ||
      content.criteria.some((criterion) => criterion.level === null)
    ) {
      throw new PerformanceError('invalid_input', 'every criterion needs a level before signing')
    }
    if (!(await this.deps.store.signSelf(review.id)))
      throw new PerformanceError('invalid_state', 'the self review is not waiting for the person')
    return this.selfView(viewer, (await this.deps.store.review(id)) as ReviewRow, cycle)
  }

  async calibrationSuggestions(viewer: Viewer, id: string) {
    this.requirePeopleTeam(viewer)
    const cycle = await this.requireCycle(id)
    if (cycle.status !== 'open') return []
    const reader: Reader = { personId: viewer.personId, purpose: 'performance_calibration_suggestions' }
    const signed = (await this.deps.store.reviewsOf([id])).filter(
      (review) => review.status === 'signed' || review.status === 'closed',
    )
    const rows: CalibrationInput[] = []
    for (const review of signed) {
      const [placement, draft, self] = await Promise.all([
        this.openJson<Placement>(reader, review, PLACEMENT_FIELD, review.placement),
        this.openJson<Draft>(reader, review, DRAFT_FIELD, review.draft),
        review.selfStatus === 'signed'
          ? this.openJson<ReviewContent>(reader, review, SELF_CONTENT_FIELD, review.selfContent)
          : Promise.resolve(null),
      ])
      if (!placement?.proposed) continue
      rows.push({
        reviewId: review.id,
        reviewerId: review.reviewerId,
        proposed: placement.proposed,
        calibrated:
          review.status === 'closed' ? (placement.calibrated ?? placement.proposed) : placement.calibrated,
        fromEvidence: draft
          ? placementOf(cycle.model, {
              criteria: draft.criteria.map(({ key, level, text }) => ({ key, level, text })),
              strongest: draft.strongest,
              toDevelop: draft.toDevelop,
            })
          : null,
        evidence: draft ? draft.criteria.reduce((sum, criterion) => sum + criterion.evidence.length, 0) : -1,
        self: self && sameKeys(cycle.model, self) ? placementOf(cycle.model, self) : null,
      })
    }
    return suggestCalibration(rows)
  }

  tick(): Promise<void> {
    if (!this.ticking)
      this.ticking = this.runTick().finally(() => {
        this.ticking = null
      })
    return this.ticking
  }

  private async runTick(): Promise<void> {
    if (!this.swept) {
      this.swept = true
      await this.requeueUnsupportedDrafts().catch((error: unknown) =>
        console.error('performance redraft sweep failed', shortError(error)),
      )
    }
    for (const review of await this.deps.store.drafting(20)) {
      await this.draft(review).catch((error: unknown) =>
        console.error(`performance draft ${review.id} failed`, shortError(error)),
      )
    }
    for (const review of await this.deps.store.selfDrafting(20)) {
      await this.draftSelf(review).catch((error: unknown) =>
        console.error(`performance self draft ${review.id} failed`, shortError(error)),
      )
    }
    await this.notifyReviewers()
    await this.chaseReviewers()
    await this.notifyPeople()
    await this.chasePeople()
  }

  private tickSoon(): void {
    const running = this.ticking
    setImmediate(() => {
      const next = running ? running.then(() => this.tick()) : this.tick()
      next.catch((error: unknown) => console.error('performance tick failed', shortError(error)))
    })
  }

  startTicker(intervalMs = 5 * 60 * 1000): void {
    if (this.ticker) return
    this.ticker = setInterval(() => {
      this.tick().catch((error: unknown) => console.error('performance tick failed', shortError(error)))
    }, intervalMs)
    this.ticker.unref()
  }

  stopTicker(): void {
    if (this.ticker) clearInterval(this.ticker)
    this.ticker = null
  }

  private async draft(review: ReviewRow): Promise<void> {
    const cycle = await this.requireCycle(review.cycleId)
    const attempts = await this.deps.store.countDraftAttempt(review.id)
    const person = await this.deps.core.getPerson(review.personId)
    if (!person) return
    let draft: Draft | null = null
    try {
      const reader: Reader = { agent: AGENT, purpose: 'performance_review_draft' }
      const tenureDays = person.startDate ? daysBetween(person.startDate, cycle.periodEnd) : null
      const applicationId =
        tenureDays !== null && tenureDays < NEW_PERSON_DAYS
          ? await this.deps.hiring.applicationOf(person.id)
          : null
      const [evidence, hiring, positions] = await Promise.all([
        this.deps.evidence.reviewEvidenceOf(reader, person.id, cycle.periodStart, cycle.periodEnd),
        applicationId ? this.deps.hiring.evidence(applicationId) : Promise.resolve(undefined),
        this.deps.core.listPositions(),
      ])
      draft = await draftReview(this.deps.gateway, this.deps.actions, {
        subjectRef: `performance_review:${review.id}`,
        model: cycle.model,
        periodStart: cycle.periodStart,
        periodEnd: cycle.periodEnd,
        role: positions.find((position) => position.id === person.positionId)?.title ?? null,
        tenureDays,
        evidence,
        hiring: hiring ?? null,
      })
    } catch (error) {
      const off = error instanceof ModelGatewayError && error.code === 'not_configured'
      if (!off && attempts < MAX_DRAFT_ATTEMPTS) {
        console.error(`performance draft ${review.id} failed`, shortError(error))
        return
      }
    }
    const content: ReviewContent = draft ? contentOf(draft) : emptyContent(cycle.model)
    await this.deps.store.saveDraft(
      review.id,
      draft ? await this.deps.vault.seal(this.ref(review, DRAFT_FIELD), JSON.stringify(draft)) : null,
      await this.deps.vault.seal(this.ref(review, CONTENT_FIELD), JSON.stringify(content)),
    )
  }

  private async requeueUnsupportedDrafts(): Promise<void> {
    const cycles = (await this.deps.store.cycles()).filter((cycle) => cycle.status === 'open')
    const reviews = await this.deps.store.reviewsOf(cycles.map((cycle) => cycle.id))
    const leaderReader: Reader = { agent: AGENT, purpose: 'performance_review_draft' }
    const selfReader: Reader = { agent: AGENT, purpose: 'performance_self_review_draft' }
    for (const review of reviews) {
      if (
        review.status === 'to_sign' &&
        review.content &&
        (await this.untouchedUnsupported(
          leaderReader,
          review,
          DRAFT_FIELD,
          CONTENT_FIELD,
          review.draft,
          review.content,
        ))
      )
        await this.deps.store.requeueDraft(review.id, review.content)
      if (
        review.selfStatus === 'to_sign' &&
        review.selfContent &&
        (await this.untouchedUnsupported(
          selfReader,
          review,
          SELF_DRAFT_FIELD,
          SELF_CONTENT_FIELD,
          review.selfDraft,
          review.selfContent,
        ))
      )
        await this.deps.store.requeueSelfDraft(review.id, review.selfContent)
    }
  }

  private async untouchedUnsupported(
    reader: Reader,
    review: ReviewRow,
    draftField: string,
    contentField: string,
    sealedDraft: string | null,
    sealedContent: string,
  ): Promise<boolean> {
    const draft = await this.openJson<Draft>(reader, review, draftField, sealedDraft)
    if (!draft || !hasUnsupportedLevel(draft)) return false
    const content = await this.openJson<ReviewContent>(reader, review, contentField, sealedContent)
    return content !== null && JSON.stringify(content) === JSON.stringify(contentOf(draft))
  }

  private async notifyReviewers(): Promise<void> {
    const cycles = (await this.deps.store.cycles()).filter((cycle) => cycle.status === 'open')
    const reviews = await this.deps.store.reviewsOf(cycles.map((cycle) => cycle.id))
    for (const cycle of cycles) {
      const own = reviews.filter((review) => review.cycleId === cycle.id && review.status !== 'excluded')
      const reviewers = new Set(own.flatMap((review) => (review.reviewerId ? [review.reviewerId] : [])))
      for (const reviewerId of reviewers) {
        const theirs = own.filter((review) => review.reviewerId === reviewerId)
        if (theirs.some((review) => review.status === 'drafting')) continue
        const pending = theirs.filter((review) => !review.notifiedAt)
        if (pending.length === 0) continue
        await this.deps.store.markNotified(pending.map((review) => review.id))
        await this.tellReviewer(
          cycle,
          reviewerId,
          theirs.filter((review) => review.status === 'to_sign').length,
        )
      }
    }
  }

  private async chaseReviewers(): Promise<void> {
    const today = this.today()
    const cycles = (await this.deps.store.cycles()).filter((cycle) => cycle.status === 'open')
    const reviews = await this.deps.store.reviewsOf(cycles.map((cycle) => cycle.id))
    for (const cycle of cycles) {
      const own = reviews.filter((review) => review.cycleId === cycle.id && review.status !== 'excluded')
      const reviewers = new Set(own.flatMap((review) => (review.reviewerId ? [review.reviewerId] : [])))
      for (const reviewerId of reviewers) {
        const theirs = own.filter((review) => review.reviewerId === reviewerId)
        if (theirs.some((review) => review.status === 'drafting' || !review.notifiedAt)) continue
        const toSign = theirs.filter((review) => review.status === 'to_sign')
        if (toSign.length === 0) continue
        const lastChased = toSign
          .map((review) => review.chasedAt ?? review.notifiedAt)
          .filter((at): at is string => at !== null)
          .sort()
          .at(-1)
        const kind = chaseKind(
          today,
          cycle.signBy,
          lastChased ? localDate(new Date(lastChased), this.timeZone) : null,
        )
        if (!kind) continue
        if (await this.tellReviewer(cycle, reviewerId, toSign.length, kind))
          await this.deps.store.markChased(
            toSign.map((review) => review.id),
            this.now(),
          )
      }
    }
  }

  private async tellReviewer(
    cycle: CycleRow,
    reviewerId: string,
    toSign: number,
    kind: 'ready' | 'due' | 'late' = 'ready',
  ): Promise<boolean> {
    const { slack, core } = this.deps
    if (!slack || toSign === 0) return false
    try {
      const reviewer = await core.getPerson(reviewerId)
      if (!reviewer || reviewer.status === 'offboarded') return false
      const userId = await slack.direct.userByEmail(reviewer.workEmail.toLowerCase())
      if (!userId) return false
      const url = `${this.deps.baseUrl.replace(/\/$/, '')}/reviews/cycles/${cycle.id}`
      const people = toSign === 1 ? '1 pessoa' : `${toSign} pessoas`
      const left = toSign === 1 ? 'falta 1 avaliação' : `faltam ${toSign} avaliações`
      const text = {
        ready: `Oi, ${firstName(reviewer)}! Os rascunhos da ${cycle.name} do seu time estão prontos (${people}). Revise, ajuste e assine até ${shortDate(cycle.signBy)}: <${url}|abrir na Colmeia>.`,
        due: `Oi, ${firstName(reviewer)}! Na ${cycle.name}, ${left} do seu time para assinar até ${shortDate(cycle.signBy)}. Os rascunhos já estão prontos: <${url}|abrir na Colmeia>.`,
        late: `Oi, ${firstName(reviewer)}! O prazo da ${cycle.name} era ${shortDate(cycle.signBy)} e ainda ${left} do seu time. O time de Gente calibra em ${shortDate(cycle.calibrationOn)}: <${url}|abrir na Colmeia>.`,
      }[kind]
      await slack.direct.direct(userId, { text })
      return true
    } catch (error) {
      console.error(`performance reviewer ${reviewerId} not told`, shortError(error))
      return false
    }
  }

  private async draftSelf(review: ReviewRow): Promise<void> {
    const cycle = await this.requireCycle(review.cycleId)
    const attempts = await this.deps.store.countSelfDraftAttempt(review.id)
    const person = await this.deps.core.getPerson(review.personId)
    if (!person) return
    let draft: Draft | null = null
    try {
      const reader: Reader = { agent: AGENT, purpose: 'performance_self_review_draft' }
      const [evidence, positions] = await Promise.all([
        this.deps.evidence.reviewEvidenceOf(reader, person.id, cycle.periodStart, cycle.periodEnd),
        this.deps.core.listPositions(),
      ])
      draft = await draftReview(this.deps.gateway, this.deps.actions, {
        subjectRef: `performance_self_review:${review.id}`,
        model: cycle.model,
        periodStart: cycle.periodStart,
        periodEnd: cycle.periodEnd,
        role: positions.find((position) => position.id === person.positionId)?.title ?? null,
        tenureDays: person.startDate ? daysBetween(person.startDate, cycle.periodEnd) : null,
        evidence: { ...evidence, notes: [] },
        hiring: null,
        voice: 'self',
      })
    } catch (error) {
      const off = error instanceof ModelGatewayError && error.code === 'not_configured'
      if (!off && attempts < MAX_DRAFT_ATTEMPTS) {
        console.error(`performance self draft ${review.id} failed`, shortError(error))
        return
      }
    }
    const content: ReviewContent = draft ? contentOf(draft) : emptyContent(cycle.model)
    await this.deps.store.saveSelfDraft(
      review.id,
      draft ? await this.deps.vault.seal(this.ref(review, SELF_DRAFT_FIELD), JSON.stringify(draft)) : null,
      await this.deps.vault.seal(this.ref(review, SELF_CONTENT_FIELD), JSON.stringify(content)),
    )
  }

  private async openSelfReviews(): Promise<{ cycle: CycleRow; review: ReviewRow }[]> {
    const cycles = (await this.deps.store.cycles()).filter(
      (cycle) => cycle.status === 'open' && cycle.selfReview,
    )
    const reviews = await this.deps.store.reviewsOf(cycles.map((cycle) => cycle.id))
    return reviews.flatMap((review) => {
      const cycle = cycles.find((candidate) => candidate.id === review.cycleId)
      return cycle && review.selfStatus === 'to_sign' ? [{ cycle, review }] : []
    })
  }

  private async notifyPeople(): Promise<void> {
    for (const { cycle, review } of await this.openSelfReviews()) {
      if (review.selfNotifiedAt) continue
      await this.deps.store.markSelfNotified([review.id])
      await this.tellPerson(cycle, review.personId)
    }
  }

  private async chasePeople(): Promise<void> {
    const today = this.today()
    for (const { cycle, review } of await this.openSelfReviews()) {
      if (!review.selfNotifiedAt) continue
      const last = review.selfChasedAt ?? review.selfNotifiedAt
      const kind = chaseKind(today, cycle.signBy, localDate(new Date(last), this.timeZone))
      if (!kind) continue
      if (await this.tellPerson(cycle, review.personId, kind))
        await this.deps.store.markSelfChased([review.id], this.now())
    }
  }

  private async tellPerson(
    cycle: CycleRow,
    personId: string,
    kind: 'ready' | 'due' | 'late' = 'ready',
  ): Promise<boolean> {
    const { slack, core } = this.deps
    if (!slack) return false
    try {
      const person = await core.getPerson(personId)
      if (!person || person.status === 'offboarded') return false
      const userId = await slack.direct.userByEmail(person.workEmail.toLowerCase())
      if (!userId) return false
      const url = `${this.deps.baseUrl.replace(/\/$/, '')}/me/reviews`
      const text = {
        ready: `Oi, ${firstName(person)}! A ${cycle.name} começou e a IA já escreveu um rascunho da sua autoavaliação, a partir das suas conversas e feedbacks do período. Revise, ajuste e assine até ${shortDate(cycle.signBy)}: <${url}|abrir na Colmeia>.`,
        due: `Oi, ${firstName(person)}! Sua autoavaliação da ${cycle.name} fecha em ${shortDate(cycle.signBy)}. O rascunho já está pronto: <${url}|abrir na Colmeia>.`,
        late: `Oi, ${firstName(person)}! O prazo da sua autoavaliação da ${cycle.name} era ${shortDate(cycle.signBy)}. Sua liderança lê a autoavaliação antes da calibração, em ${shortDate(cycle.calibrationOn)}: <${url}|abrir na Colmeia>.`,
      }[kind]
      await slack.direct.direct(userId, { text })
      return true
    } catch (error) {
      console.error(`performance person ${personId} not told`, shortError(error))
      return false
    }
  }
}
