import type { Feature } from '../../app/feature.js'
import { FeedbackPage } from './feedback-page.js'
import './feedback.css'

export const feature: Feature = {
  id: 'feedback',
  routes: [{ path: 'me/feedback', element: <FeedbackPage /> }],
  nav: [{ slot: 'my_feedback', to: '/me/feedback' }],
}
