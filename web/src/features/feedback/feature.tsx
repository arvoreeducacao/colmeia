import { useResource } from '../../api/use-resource.js'
import type { Feature } from '../../app/feature.js'
import { loadWaiting } from './api.js'
import { FeedbackItemPage } from './feedback-item-page.js'
import { FeedbackPage } from './feedback-page.js'
import './feedback.css'

function useWaitingBadge(): number | undefined {
  const resource = useResource(loadWaiting, { live: true })
  return resource.status === 'ready' ? resource.data.count || undefined : undefined
}

export const feature: Feature = {
  id: 'feedback',
  routes: [
    { path: 'me/feedback', element: <FeedbackPage /> },
    { path: 'me/feedback/:feedbackId', element: <FeedbackItemPage /> },
  ],
  nav: [{ slot: 'my_feedback', to: '/me/feedback', useBadge: useWaitingBadge, strongBadge: true }],
}
