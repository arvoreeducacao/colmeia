import { useResource } from '../../api/use-resource.js'
import type { Feature } from '../../app/feature.js'
import type { Session } from '../../session/session.js'
import { loadCandidates, loadPlans } from './api.js'
import { MyPlanPage } from './mine-page.js'
import { PlanPage } from './plan-page.js'
import { PlansPage } from './plans-page.js'
import './development.css'

const followsAllPlans = (session: Session) => session.roles.includes('people_team')

function useStalledBadge(): number | undefined {
  const resource = useResource(loadPlans)
  if (resource.status !== 'ready') return undefined
  return resource.data.filter((plan) => plan.stalled !== null).length || undefined
}

function useLeadsSomePlan(): boolean {
  const plans = useResource(loadPlans)
  const candidates = useResource(loadCandidates)
  return (
    (plans.status === 'ready' && plans.data.length > 0) ||
    (candidates.status === 'ready' && candidates.data.length > 0)
  )
}

export const feature: Feature = {
  id: 'development',
  routes: [
    { path: 'development', element: <PlansPage /> },
    { path: 'development/plans/:planId', element: <PlanPage /> },
    { path: 'me/development', element: <MyPlanPage /> },
  ],
  nav: [
    { slot: 'development', to: '/development', visible: followsAllPlans, useBadge: useStalledBadge },
    {
      slot: 'team_development',
      to: '/development',
      visible: (session) => !followsAllPlans(session),
      useVisible: useLeadsSomePlan,
    },
    { slot: 'my_development', to: '/me/development' },
  ],
}
