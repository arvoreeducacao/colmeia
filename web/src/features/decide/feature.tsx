import type { Feature } from '../../app/feature.js'
import { hasPeopleOpsAccess } from '../../session/session.js'
import { DecidePage, useDecisions } from './decide-page.js'
import './decide.css'

function useDecisionsBadge(): number | undefined {
  const resource = useDecisions()
  return resource.status === 'ready' ? resource.data.decisions.length : undefined
}

export const feature: Feature = {
  id: 'decide',
  routes: [{ path: 'decide', element: <DecidePage /> }],
  nav: [
    {
      slot: 'decide',
      to: '/decide',
      visible: hasPeopleOpsAccess,
      useBadge: useDecisionsBadge,
      strongBadge: true,
    },
  ],
}
