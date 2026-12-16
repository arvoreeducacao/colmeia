import { useCallback } from 'react'
import { useResource } from '../../api/use-resource.js'
import type { Feature } from '../../app/feature.js'
import type { Session } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { loadProbationList } from './probation-api.js'
import { ProbationPage } from './probation-page.js'
import './reviews.css'

export const canFollowProbation = (session: Session) => session.roles.includes('people_team')

function useWaitingDecisionBadge(): number | undefined {
  const session = useSession()
  const load = useCallback((signal: AbortSignal) => loadProbationList('open', session)(signal), [session])
  const resource = useResource(load)
  if (resource.status !== 'ready') return undefined
  return resource.data.filter((period) => period.waitingDecision).length
}

export const feature: Feature = {
  id: 'reviews',
  routes: [{ path: 'probation', element: <ProbationPage /> }],
  nav: [
    { slot: 'probation', to: '/probation', visible: canFollowProbation, useBadge: useWaitingDecisionBadge },
  ],
}
