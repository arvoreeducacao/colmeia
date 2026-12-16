import { useCallback } from 'react'
import { useResource } from '../../api/use-resource.js'
import type { Feature } from '../../app/feature.js'
import type { Session } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { loadCycles } from './performance-api.js'
import { CyclePage } from './performance-cycle-page.js'
import { CycleFormPage, CyclesPage } from './performance-cycles-page.js'
import { MyReviewsPage } from './performance-mine-page.js'
import { loadProbationList } from './probation-api.js'
import { ProbationPage } from './probation-page.js'
import './performance.css'
import './reviews.css'

export const canFollowReviews = (session: Session) => session.roles.includes('people_team')

function useWaitingDecisionBadge(): number | undefined {
  const session = useSession()
  const load = useCallback((signal: AbortSignal) => loadProbationList('open', session)(signal), [session])
  const resource = useResource(load)
  if (resource.status !== 'ready') return undefined
  return resource.data.filter((period) => period.waitingDecision).length
}

function useReviewsSomeoneInACycle(): boolean {
  const resource = useResource(loadCycles)
  return resource.status === 'ready' && resource.data.length > 0
}

export const feature: Feature = {
  id: 'reviews',
  routes: [
    { path: 'probation', element: <ProbationPage /> },
    { path: 'reviews/cycles', element: <CyclesPage /> },
    { path: 'reviews/cycles/new', element: <CycleFormPage /> },
    { path: 'reviews/cycles/:cycleId', element: <CyclePage /> },
    { path: 'reviews/cycles/:cycleId/edit', element: <CycleFormPage /> },
    { path: 'me/reviews', element: <MyReviewsPage /> },
  ],
  nav: [
    { slot: 'probation', to: '/probation', visible: canFollowReviews, useBadge: useWaitingDecisionBadge },
    { slot: 'performance', to: '/reviews/cycles', visible: canFollowReviews },
    {
      slot: 'team_reviews',
      to: '/reviews/cycles',
      visible: (session) => !canFollowReviews(session),
      useVisible: useReviewsSomeoneInACycle,
    },
    { slot: 'my_reviews', to: '/me/reviews' },
  ],
}
