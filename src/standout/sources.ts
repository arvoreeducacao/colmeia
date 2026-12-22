import type { CoreStore } from '../core/store.js'
import type { Person, Viewer } from '../core/types.js'
import type { EvidenceSourcesService } from '../evidence/service.js'
import type { PastReviewService } from '../past-reviews/service.js'
import type { PerformanceService } from '../reviews/performance/service.js'
import type { ProbationService } from '../reviews/probation/service.js'
import { withoutForbidden } from './guard.js'
import type { StandoutSource } from './service.js'

const systemReader: Viewer = {
  personId: '00000000-0000-0000-0000-000000000000',
  roles: ['people_team'],
}

const levelText = { below: 'below what the role needs', meets: 'meets the role', above: 'above the role' }
const signalText = { ok: 'going well', watch: 'to watch', risk: 'at risk' }

const lines = (...items: (string | null | false | undefined)[]) => items.filter(Boolean).join('\n')

export function reviewSource(
  performance: Pick<PerformanceService, 'signedStamp' | 'signedReviews'>,
): StandoutSource {
  return {
    stampOf: ({ id }) => performance.signedStamp(id),
    async itemsOf(reader, { id }) {
      const reviews = await performance.signedReviews(reader, id)
      return reviews.map((review) => ({
        source: 'review' as const,
        name: review.cycle,
        at: review.signedAt,
        to: `/reviews/cycles/${review.cycleId}`,
        text: lines(
          ...review.criteria.map((criterion) =>
            lines(
              `${criterion.name}: ${criterion.level ? levelText[criterion.level] : 'no level'}`,
              criterion.text,
            ),
          ),
          review.strongest && `Strongest: ${review.strongest}`,
          review.toDevelop && `To develop: ${review.toDevelop}`,
        ),
      }))
    },
  }
}

export function pastReviewSource(past: Pick<PastReviewService, 'stampOf' | 'evidenceOf'>): StandoutSource {
  return {
    stampOf: ({ id }) => past.stampOf(id),
    async itemsOf(reader, { id, leaderId }) {
      const { reviews, feedbacks } = await past.evidenceOf(reader, id)
      const colleagues = [
        ...new Set(feedbacks.map(({ giver }) => giver).filter((giver) => giver !== leaderId)),
      ]
      const writer = (giver: string) =>
        giver === leaderId ? 'Written by the leader' : `Written by colleague ${colleagues.indexOf(giver) + 1}`
      return [
        ...reviews.map((review) => ({
          source: 'past_review' as const,
          name: review.cycle.name,
          at: review.cycle.endsOn,
          to: `/reviews/history/reviews/${review.id}`,
          text: lines(
            review.result.average !== null &&
              `Average ${review.result.average}${review.result.scaleMax ? ` of ${review.result.scaleMax}` : ''}`,
            ...review.result.criteria.map((criterion) =>
              lines(
                `${criterion.name}: average ${criterion.average ?? 'unknown'}, leader ${criterion.leader ?? 'unknown'}`,
                ...criterion.comments.map((comment) => `- ${comment.text}`),
              ),
            ),
          ),
        })),
        ...feedbacks.map((feedback) => ({
          source: 'past_feedback' as const,
          name: null,
          at: feedback.givenOn,
          to: `/reviews/history/feedbacks/${feedback.id}`,
          text: withoutForbidden(feedback.text) && lines(writer(feedback.giver), feedback.text),
        })),
      ]
    },
  }
}

export function probationSource(
  probation: Pick<ProbationService, 'readingStamp' | 'readingFor'>,
): StandoutSource {
  return {
    stampOf: ({ id }) => probation.readingStamp(id),
    async itemsOf(reader, { id }) {
      const last = await probation.readingFor(reader, id)
      if (!last?.reading) return []
      return [
        {
          source: 'probation' as const,
          name: last.day === null ? null : String(last.day),
          at: last.readAt,
          to: `/people/${id}?tab=journey`,
          text: lines(
            ...last.reading.rows.map((row) => `${row.topic} (${signalText[row.signal]}): ${row.today}`),
          ),
        },
      ]
    },
  }
}

export function positionSource(core: Pick<CoreStore, 'listEvents'>): StandoutSource {
  const changes = async (person: Person) =>
    (await core.listEvents(systemReader, person.id)).filter(
      (event) => event.type === 'position_changed' && event.tier === 'general',
    )
  return {
    stampOf: async (person) => (await changes(person)).map((event) => event.id),
    itemsOf: async (_reader, person) =>
      (await changes(person)).map((event) => ({
        source: 'position' as const,
        name: null,
        at: event.occurredAt,
        to: `/people/${person.id}?tab=journey`,
        text: event.summary,
      })),
  }
}

export function workSource(work: Pick<EvidenceSourcesService, 'sourcesFor' | 'workOf'>): StandoutSource {
  return {
    stampOf: async () => [],
    async itemsOf(_reader, person, from, to) {
      const items = await work.workOf(person, await work.sourcesFor(person), from, to)
      return items.map((item) => ({
        source: 'work' as const,
        name: item.title,
        at: item.at,
        to: item.url,
        text: `${item.kind} in ${item.place}: ${item.title}`,
      }))
    },
  }
}
