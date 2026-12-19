import { useResource } from '../../api/use-resource.js'
import { loadSelfReviews, type SelfReview } from './performance-api.js'

export function pendingSelfReviews(reviews: readonly SelfReview[]): SelfReview[] {
  return reviews
    .filter((review) => review.cycle.status === 'open' && review.status === 'to_sign')
    .sort((a, b) => a.cycle.signBy.localeCompare(b.cycle.signBy))
}

export function usePendingSelfReviews(): SelfReview[] | undefined {
  const resource = useResource(loadSelfReviews, { live: true })
  return resource.status === 'ready' ? pendingSelfReviews(resource.data) : undefined
}

export function useSelfReviewBadge(): number | undefined {
  return usePendingSelfReviews()?.length
}
