import { useCallback } from 'react'
import { useResource } from '../../api/use-resource.js'
import type { Feature } from '../../app/feature.js'
import { leadsSomeone } from '../../session/session.js'
import { loadBoard } from './api.js'
import { MonthMirrorPage } from './month-mirror.js'
import { MyTimeOffPage, TeamTimeOffPage } from './my-time-off-page.js'
import { canSeeCompanyBoard, PeopleTimeOffPage } from './people-time-off-page.js'
import { TimeClockPage } from './time-clock-page.js'
import './time.css'

function useTeamTimeOffBadge(): number | undefined {
  const load = useCallback((signal: AbortSignal) => loadBoard({ scope: 'mine' })(signal), [])
  const resource = useResource(load)
  if (resource.status !== 'ready') return undefined
  return resource.data.stats.pendingToDecide || undefined
}

export const feature: Feature = {
  id: 'time',
  routes: [
    { path: 'me/time-clock', element: <TimeClockPage /> },
    { path: 'me/time-clock/month', element: <MonthMirrorPage /> },
    { path: 'me/time-off', element: <MyTimeOffPage /> },
    { path: 'me/team/time-off', element: <TeamTimeOffPage /> },
    { path: 'time-off', element: <PeopleTimeOffPage /> },
  ],
  nav: [
    { slot: 'time_off', to: '/time-off', visible: canSeeCompanyBoard },
    { slot: 'time_clock', to: '/me/time-clock' },
    { slot: 'my_time_off', to: '/me/time-off' },
    {
      slot: 'team_time_off',
      to: '/me/team/time-off',
      visible: leadsSomeone,
      useBadge: useTeamTimeOffBadge,
    },
  ],
}
