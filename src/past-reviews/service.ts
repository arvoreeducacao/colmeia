import { MIN_GROUP_SIZE } from '../core/groups.js'
import type { CoreStore } from '../core/store.js'
import type { Person, Role, Viewer } from '../core/types.js'
import { stableId } from '../people-import/plan.js'
import type { Reader } from '../security/audit.js'
import type { FieldVault, SealedRef } from '../security/vault.js'
import { isPeopleTeam, pastFeedbackAccess, pastReviewAccess } from './access.js'
import {
  groupedQuestion,
  importSource,
  isEmptyResult,
  type PastImport,
  type SourcePerson,
  type SurveyQuestion,
  storedReviewSchema,
  storedSurveySchema,
  toStoredReview,
  type VisibleReview,
  visibleReview,
} from './model.js'
import type { CycleRow, FeedbackRow, PastReviewStore, ReviewRow, SurveyRow } from './store.js'

export const pastImporterRoles: readonly Role[] = ['people_team', 'admin']

export const PAST_PURPOSE = 'past_reviews'

export const pastScopes = ['all', 'mine', 'team'] as const
export type PastScope = (typeof pastScopes)[number]

const readerIn = (viewer: Viewer, scope: PastScope): Viewer =>
  scope === 'all' ? viewer : { ...viewer, roles: viewer.roles.filter((role) => role !== 'people_team') }

const reviewInScope = (viewer: Viewer, personId: string | null, scope: PastScope) =>
  scope === 'all' || (personId === viewer.personId) === (scope === 'mine')

type PersonRef = { id: string | null; name: string; left: boolean }

export type ReviewItem = { id: number; cycle: CycleRow; person: PersonRef; own: boolean; released: boolean }
export type FeedbackItem = {
  id: number
  giver: PersonRef | null
  receiver: PersonRef
  kind: FeedbackRow['kind']
  givenOn: string
  hasText: boolean
}
export type SurveyItem = SurveyRow

export type PastOverview = {
  reviews: ReviewItem[]
  feedbacks: FeedbackItem[]
  surveys: SurveyItem[] | null
}

export type PastImportReport = {
  write: boolean
  cycles: number
  reviews: { ready: number; withoutPerson: number; empty: number; unknownCycle: number }
  feedbacks: { ready: number; withoutPerson: number; withoutText: number }
  surveys: { ready: number; belowMinimum: number; hiddenQuestions: number }
}

const reviewRef = (row: Pick<ReviewRow, 'id' | 'personId' | 'personSourceId'>): SealedRef => ({
  subject: {
    kind: 'person',
    id: row.personId ?? stableId(importSource, 'person', String(row.personSourceId)),
  },
  field: 'past_review',
  tier: 'development',
  scope: String(row.id),
})

const feedbackRef = (row: Pick<FeedbackRow, 'id' | 'receiverId' | 'receiverSourceId'>): SealedRef => ({
  subject: {
    kind: 'person',
    id: row.receiverId ?? stableId(importSource, 'person', String(row.receiverSourceId)),
  },
  field: 'past_feedback',
  tier: 'development',
  scope: String(row.id),
})

const surveyRef = (id: number): SealedRef => ({
  subject: { kind: 'survey', id: stableId(importSource, 'survey', String(id)) },
  field: 'past_survey',
  tier: 'development',
})

const normalized = (email: string) => email.trim().toLowerCase()

export class PastReviewService {
  constructor(
    private readonly deps: {
      store: PastReviewStore
      core: Pick<CoreStore, 'listPeople' | 'reportingLines'>
      vault: FieldVault
    },
  ) {}

  private async people(): Promise<Map<string, Person>> {
    return new Map((await this.deps.core.listPeople()).map((person) => [person.id, person]))
  }

  private ref(people: ReadonlyMap<string, Person>, id: string | null, name: string): PersonRef {
    const person = id ? people.get(id) : undefined
    return {
      id: person?.id ?? null,
      name: person ? (person.preferredName ?? person.name) : name,
      left: !person || person.status === 'offboarded',
    }
  }

  async overview(asking: Viewer, scope: PastScope = 'all'): Promise<PastOverview> {
    const viewer = readerIn(asking, scope)
    const { store, core } = this.deps
    const [people, lines, cycles, reviews, feedbacks, surveys] = await Promise.all([
      this.people(),
      core.reportingLines(),
      store.cycles(),
      store.reviews(),
      scope === 'team' ? [] : store.feedbacks(),
      isPeopleTeam(viewer) ? store.surveys() : null,
    ])
    const cycleOf = new Map(cycles.map((cycle) => [cycle.id, cycle]))
    return {
      reviews: reviews.flatMap((row) => {
        const person = this.ref(people, row.personId, row.personName)
        const cycle = cycleOf.get(row.cycleId)
        const access = pastReviewAccess(viewer, { ...row, left: person.left }, lines)
        if (!access.read || !cycle || !reviewInScope(viewer, row.personId, scope)) return []
        return [{ id: row.id, cycle, person, own: row.personId === viewer.personId, released: row.released }]
      }),
      feedbacks: feedbacks.flatMap((row) => {
        const access = this.feedbackAccess(viewer, people, row)
        return access.read ? [this.feedbackItem(people, row, access.giver, row.hasText)] : []
      }),
      surveys,
    }
  }

  private feedbackAccess(viewer: Viewer, people: ReadonlyMap<string, Person>, row: FeedbackRow) {
    const { left } = this.ref(people, row.receiverId, row.receiverName)
    return pastFeedbackAccess(viewer, { ...row, receiverLeft: left })
  }

  private feedbackItem(
    people: ReadonlyMap<string, Person>,
    row: FeedbackRow,
    showGiver: boolean,
    hasText: boolean,
  ): FeedbackItem {
    return {
      id: row.id,
      giver: showGiver ? this.ref(people, row.giverId, row.giverName) : null,
      receiver: this.ref(people, row.receiverId, row.receiverName),
      kind: row.kind,
      givenOn: row.givenOn,
      hasText,
    }
  }

  async review(
    asking: Viewer,
    id: number,
    scope: PastScope = 'all',
  ): Promise<(ReviewItem & { result: VisibleReview }) | null> {
    const viewer = readerIn(asking, scope)
    const { store, core, vault } = this.deps
    const row = await store.review(id)
    if (!row || !reviewInScope(viewer, row.personId, scope)) return null
    const [people, lines, cycles] = await Promise.all([this.people(), core.reportingLines(), store.cycles()])
    const person = this.ref(people, row.personId, row.personName)
    const cycle = cycles.find((item) => item.id === row.cycleId)
    const access = pastReviewAccess(viewer, { ...row, left: person.left }, lines)
    if (!access.read || !cycle) return null
    const [content] = await vault.read({ personId: viewer.personId, purpose: PAST_PURPOSE }, [
      { ...reviewRef(row), sealed: row.content },
    ])
    return {
      id: row.id,
      cycle,
      person,
      own: row.personId === viewer.personId,
      released: row.released,
      result: visibleReview(storedReviewSchema.parse(JSON.parse(content ?? '')), access.authors),
    }
  }

  async feedback(
    asking: Viewer,
    id: number,
    scope: PastScope = 'all',
  ): Promise<(FeedbackItem & { text: string | null }) | null> {
    if (scope === 'team') return null
    const viewer = readerIn(asking, scope)
    const row = await this.deps.store.feedback(id)
    if (!row) return null
    const people = await this.people()
    const access = this.feedbackAccess(viewer, people, row)
    if (!access.read) return null
    const [text] = await this.deps.vault.read({ personId: viewer.personId, purpose: PAST_PURPOSE }, [
      { ...feedbackRef(row), sealed: row.content },
    ])
    return {
      ...this.feedbackItem(people, row, access.giver, row.content !== null),
      text: text ?? null,
    }
  }

  private async receivedBy(personId: string) {
    const { store } = this.deps
    const [reviews, feedbacks] = await Promise.all([store.reviewsOf(personId), store.feedbacksOf(personId)])
    return { reviews, feedbacks: feedbacks.filter((row) => row.content !== null) }
  }

  async stampOf(personId: string): Promise<string[]> {
    const { reviews, feedbacks } = await this.receivedBy(personId)
    return [...reviews.map((row) => `review:${row.id}`), ...feedbacks.map((row) => `feedback:${row.id}`)]
  }

  async evidenceOf(reader: Reader, personId: string) {
    const { store, vault } = this.deps
    const [{ reviews, feedbacks }, cycles] = await Promise.all([this.receivedBy(personId), store.cycles()])
    const [results, texts] = await Promise.all([
      vault.read(
        reader,
        reviews.map((row) => ({ ...reviewRef(row), sealed: row.content })),
      ),
      vault.read(
        reader,
        feedbacks.map((row) => ({ ...feedbackRef(row), sealed: row.content })),
      ),
    ])
    return {
      reviews: reviews.flatMap((row, index) => {
        const cycle = cycles.find((item) => item.id === row.cycleId)
        const result = results[index]
        if (!cycle || !result) return []
        return [
          { id: row.id, cycle, result: visibleReview(storedReviewSchema.parse(JSON.parse(result)), false) },
        ]
      }),
      feedbacks: feedbacks.flatMap((row, index) => {
        const text = texts[index]
        return text ? [{ id: row.id, giver: row.giverId ?? row.giverName, givenOn: row.givenOn, text }] : []
      }),
    }
  }

  async survey(
    viewer: Viewer,
    id: number,
    scope: PastScope = 'all',
  ): Promise<(SurveyItem & { questions: SurveyQuestion[] }) | null> {
    if (!isPeopleTeam(readerIn(viewer, scope))) return null
    const row = await this.deps.store.survey(id)
    if (!row || row.answered < MIN_GROUP_SIZE) return null
    const [content] = await this.deps.vault.read({ personId: viewer.personId, purpose: PAST_PURPOSE }, [
      { ...surveyRef(row.id), sealed: row.content },
    ])
    const { content: _, ...item } = row
    const stored = storedSurveySchema.parse(JSON.parse(content ?? ''))
    return { ...item, questions: stored.questions.map(groupedQuestion) }
  }

  async import(input: PastImport, write: boolean): Promise<PastImportReport> {
    const { core, store, vault } = this.deps
    const people = await core.listPeople()
    const byId = new Set(people.map((person) => person.id))
    const byEmail = new Map(people.map((person) => [normalized(person.workEmail), person.id]))
    const match = (person: SourcePerson): string | null => {
      const found = person.email ? byEmail.get(normalized(person.email)) : undefined
      if (found) return found
      const stable = stableId(importSource, 'person', String(person.id))
      return byId.has(stable) ? stable : null
    }
    const cycleIds = new Set([
      ...input.cycles.map((cycle) => cycle.id),
      ...(await store.cycles()).map((cycle) => cycle.id),
    ])
    const known = input.reviews.filter((review) => cycleIds.has(review.cycleId))
    const filled = known.filter((review) => !isEmptyResult(review.result))
    const reviews = filled.map((review) => ({
      id: review.id,
      cycleId: review.cycleId,
      personId: match(review.person),
      personSourceId: review.person.id,
      personName: review.person.name,
      released: review.released,
      stored: toStoredReview(review.result),
    }))
    const feedbacks = input.feedbacks.map((feedback) => ({
      id: feedback.id,
      giverId: match(feedback.giver),
      giverName: feedback.giver.name,
      receiverId: match(feedback.receiver),
      receiverSourceId: feedback.receiver.id,
      receiverName: feedback.receiver.name,
      kind: feedback.kind,
      anonymous: feedback.anonymous,
      hiddenFromReceiver: feedback.hiddenFromReceiver,
      givenOn: feedback.givenOn,
      text: feedback.text,
    }))
    const grouped = input.surveys.filter((survey) => survey.answered >= MIN_GROUP_SIZE)
    const surveys = grouped.map(({ questions, ...survey }) => ({
      ...survey,
      questions: questions.map(groupedQuestion),
    }))
    const report: PastImportReport = {
      write,
      cycles: input.cycles.length,
      reviews: {
        ready: reviews.length,
        withoutPerson: reviews.filter((review) => !review.personId).length,
        empty: known.length - filled.length,
        unknownCycle: input.reviews.length - known.length,
      },
      feedbacks: {
        ready: feedbacks.length,
        withoutPerson: feedbacks.filter((feedback) => !(feedback.giverId && feedback.receiverId)).length,
        withoutText: feedbacks.filter((feedback) => feedback.text === null).length,
      },
      surveys: {
        ready: surveys.length,
        belowMinimum: input.surveys.length - grouped.length,
        hiddenQuestions: grouped
          .flatMap((survey) => survey.questions)
          .filter((question) => question.kind === 'open' || question.answered < MIN_GROUP_SIZE).length,
      },
    }
    if (!write) return report
    await store.save({
      cycles: input.cycles,
      reviews: await Promise.all(
        reviews.map(async ({ stored, ...row }) => ({
          ...row,
          content: await vault.seal(reviewRef(row), JSON.stringify(stored)),
        })),
      ),
      feedbacks: await Promise.all(
        feedbacks.map(async ({ text, ...row }) => ({
          ...row,
          content: await vault.sealNullable(feedbackRef(row), text),
        })),
      ),
      surveys: await Promise.all(
        surveys.map(async ({ questions, ...row }) => ({
          ...row,
          content: await vault.seal(surveyRef(row.id), JSON.stringify({ questions })),
        })),
      ),
    })
    return report
  }
}
