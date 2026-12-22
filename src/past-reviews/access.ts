import { isLeaderOf, type ReportingLines } from '../core/org.js'
import type { Viewer } from '../core/types.js'

export type PastReviewOwner = { personId: string | null; left: boolean; released: boolean }

export type PastReviewAccess = { read: boolean; authors: boolean }

const none: PastReviewAccess = { read: false, authors: false }

export const isPeopleTeam = (viewer: Viewer) => viewer.roles.includes('people_team')

export function pastReviewAccess(
  viewer: Viewer,
  review: PastReviewOwner,
  lines: ReportingLines,
): PastReviewAccess {
  if (review.personId === viewer.personId) return { read: review.released && !review.left, authors: false }
  if (isPeopleTeam(viewer)) return { read: true, authors: true }
  if (review.personId === null || review.left) return none
  return { read: isLeaderOf(viewer.personId, review.personId, lines), authors: false }
}

export type PastFeedbackPeople = { giverId: string | null; receiverId: string | null; anonymous: boolean }

export function pastFeedbackAccess(
  viewer: Viewer,
  feedback: PastFeedbackPeople,
): { read: boolean; giver: boolean } {
  if (feedback.giverId === viewer.personId) return { read: true, giver: true }
  if (feedback.receiverId === viewer.personId) return { read: true, giver: !feedback.anonymous }
  return { read: isPeopleTeam(viewer), giver: isPeopleTeam(viewer) }
}
