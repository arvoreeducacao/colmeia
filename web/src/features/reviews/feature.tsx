import { useCallback } from 'react'
import { useResource } from '../../api/use-resource.js'
import type { Feature } from '../../app/feature.js'
import { TeamRedirect, TeamScope } from '../../app/team-scope.js'
import { leadsSomeone, type Session } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { loadReviewsToSign, teamCyclesPath } from './performance-api.js'
import { CyclePage } from './performance-cycle-page.js'
import { CycleFormPage, CyclesPage } from './performance-cycles-page.js'
import { MyReviewsPage } from './performance-mine-page.js'
import { loadProbationList } from './probation-api.js'
import { ProbationPage } from './probation-page.js'
import { ProbationQuestionsPage } from './probation-questions.js'
import { SelfReviewNotice } from './self-review-notice.js'
import { useSelfReviewBadge } from './self-review-pending.js'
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

function useReviewsToSignBadge(): number | undefined {
  const resource = useResource(loadReviewsToSign, { live: true })
  if (resource.status !== 'ready') return undefined
  return resource.data.length
}

export const feature: Feature = {
  id: 'reviews',
  homeNotice: SelfReviewNotice,
  routes: [
    { path: 'probation', element: <ProbationPage /> },
    { path: 'probation/questions', element: <ProbationQuestionsPage /> },
    {
      path: 'reviews/cycles',
      element: (
        <TeamRedirect stay={canFollowReviews} to={teamCyclesPath}>
          <CyclesPage />
        </TeamRedirect>
      ),
    },
    { path: 'reviews/cycles/new', element: <CycleFormPage /> },
    {
      path: 'reviews/cycles/:cycleId',
      element: (
        <TeamRedirect stay={canFollowReviews} to={`${teamCyclesPath}/:cycleId`}>
          <CyclePage />
        </TeamRedirect>
      ),
    },
    { path: 'reviews/cycles/:cycleId/edit', element: <CycleFormPage /> },
    { path: 'me/reviews', element: <MyReviewsPage /> },
    {
      path: 'me/team/reviews',
      element: (
        <TeamScope>
          <CyclesPage />
        </TeamScope>
      ),
    },
    {
      path: 'me/team/reviews/:cycleId',
      element: (
        <TeamScope>
          <CyclePage />
        </TeamScope>
      ),
    },
  ],
  nav: [
    { slot: 'probation', to: '/probation', visible: canFollowReviews, useBadge: useWaitingDecisionBadge },
    { slot: 'performance', to: '/reviews/cycles', also: ['/reviews/history'], visible: canFollowReviews },
    { slot: 'team_reviews', to: teamCyclesPath, visible: leadsSomeone, useBadge: useReviewsToSignBadge },
    { slot: 'my_reviews', to: '/me/reviews', useBadge: useSelfReviewBadge },
  ],
}
