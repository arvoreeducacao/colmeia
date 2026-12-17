import { useResource } from '../../api/use-resource.js'
import type { Feature } from '../../app/feature.js'
import { loadOverview, managesGoals } from './api.js'
import { GoalPage } from './goal-page.js'
import { GoalsPage } from './goals-page.js'
import { MyGoalsPage } from './mine-page.js'
import { pendingAlerts } from './view.js'
import './goals.css'

function useAlertBadge(): number | undefined {
  const resource = useResource(loadOverview)
  if (resource.status !== 'ready') return undefined
  return pendingAlerts(resource.data.alerts).length || undefined
}

export const feature: Feature = {
  id: 'goals',
  routes: [
    { path: 'goals', element: <GoalsPage /> },
    { path: 'goals/:goalId', element: <GoalPage /> },
    { path: 'me/goals', element: <MyGoalsPage /> },
  ],
  nav: [
    { slot: 'goals', to: '/goals', visible: managesGoals, useBadge: useAlertBadge },
    { slot: 'my_goals', to: '/me/goals' },
  ],
}
