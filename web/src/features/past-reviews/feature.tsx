import type { Feature } from '../../app/feature.js'
import { TeamRedirect, TeamScope } from '../../app/team-scope.js'
import { canFollowReviews } from '../reviews/feature.js'
import { PastFeedbackPage, PastReviewPage, PastSurveyPage } from './detail-pages.js'
import { PastReviewsPage } from './history-page.js'
import { areas } from './parts.js'
import './past-reviews.css'

const own = areas.mine.path

export const feature: Feature = {
  id: 'past-reviews',
  routes: [
    {
      path: 'reviews/history',
      element: (
        <TeamRedirect stay={canFollowReviews} to={own}>
          <PastReviewsPage area="all" />
        </TeamRedirect>
      ),
    },
    {
      path: 'reviews/history/reviews/:id',
      element: (
        <TeamRedirect stay={canFollowReviews} to={`${own}/reviews/:id`}>
          <PastReviewPage area="all" />
        </TeamRedirect>
      ),
    },
    {
      path: 'reviews/history/feedbacks/:id',
      element: (
        <TeamRedirect stay={canFollowReviews} to={`${own}/feedbacks/:id`}>
          <PastFeedbackPage area="all" />
        </TeamRedirect>
      ),
    },
    {
      path: 'reviews/history/surveys/:id',
      element: (
        <TeamRedirect stay={canFollowReviews} to={own}>
          <PastSurveyPage area="all" />
        </TeamRedirect>
      ),
    },
    { path: 'me/reviews/history', element: <PastReviewsPage area="mine" /> },
    { path: 'me/reviews/history/reviews/:id', element: <PastReviewPage area="mine" /> },
    { path: 'me/reviews/history/feedbacks/:id', element: <PastFeedbackPage area="mine" /> },
    {
      path: 'me/team/reviews/history',
      element: (
        <TeamScope>
          <PastReviewsPage area="team" />
        </TeamScope>
      ),
    },
    {
      path: 'me/team/reviews/history/reviews/:id',
      element: (
        <TeamScope>
          <PastReviewPage area="team" />
        </TeamScope>
      ),
    },
  ],
}
