import type { Feature } from '../../app/feature.js'
import { PastFeedbackPage, PastReviewPage, PastSurveyPage } from './detail-pages.js'
import { PastReviewsPage } from './history-page.js'
import './past-reviews.css'

export const feature: Feature = {
  id: 'past-reviews',
  routes: [
    { path: 'reviews/history', element: <PastReviewsPage /> },
    { path: 'reviews/history/reviews/:id', element: <PastReviewPage /> },
    { path: 'reviews/history/feedbacks/:id', element: <PastFeedbackPage /> },
    { path: 'reviews/history/surveys/:id', element: <PastSurveyPage /> },
  ],
}
