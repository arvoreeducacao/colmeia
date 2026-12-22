import '../recruiting/my-openings.css'
import '../quick-links/quick-links.css'
import './people-requests.css'
import { type Resource, useResource } from '../../api/use-resource.js'
import type { Feature } from '../../app/feature.js'
import { loadOwnLinks, type OwnLinks } from '../quick-links/api.js'
import { linksIn } from '../quick-links/own-links.js'
import { loadPeopleRequests, type PeopleRequests } from './api.js'
import { PeopleRequestsPage, waitingOnYou } from './people-requests-page.js'

export const showsRequests = (resource: Resource<PeopleRequests>): boolean =>
  resource.status === 'error' || (resource.status === 'ready' && resource.data.board !== null)

export const showsBenefits = (resource: Resource<OwnLinks>): boolean =>
  resource.status === 'ready' && linksIn(resource.data, 'benefits').length > 0

function useHasRequests(): boolean {
  const requests = showsRequests(useResource(loadPeopleRequests))
  const benefits = showsBenefits(useResource(loadOwnLinks))
  return requests || benefits
}

function useWaitingBadge(): number | undefined {
  const resource = useResource(loadPeopleRequests)
  if (resource.status !== 'ready') return undefined
  return waitingOnYou(resource.data.requests).length || undefined
}

export const feature: Feature = {
  id: 'people-requests',
  routes: [{ path: 'me/requests', element: <PeopleRequestsPage /> }],
  nav: [{ slot: 'my_requests', to: '/me/requests', useVisible: useHasRequests, useBadge: useWaitingBadge }],
}
