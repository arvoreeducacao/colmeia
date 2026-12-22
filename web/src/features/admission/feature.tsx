import { Navigate } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import type { Feature } from '../../app/feature.js'
import type { Session } from '../../session/session.js'
import { useSession } from '../../session/session-context.js'
import { loadOwnLinks } from '../quick-links/api.js'
import { linksIn } from '../quick-links/own-links.js'
import { canFollowAdmissions } from './access.js'
import { AdmissionPage } from './admission-page.js'
import { AdmissionsPage } from './admissions-page.js'
import { EmailPage } from './email-page.js'
import { JourneyPage } from './journey-page.js'
import './admission.css'

export const onJourney = (session: Session) => session.journey === true

function useHasJourney(): boolean {
  const session = useSession()
  const links = useResource(loadOwnLinks)
  return onJourney(session) || (links.status === 'ready' && linksIn(links.data, 'journey').length > 0)
}

export const feature: Feature = {
  id: 'admission',
  routes: [
    { path: 'admissions', element: <AdmissionsPage /> },
    { path: 'admissions/:requestId', element: <AdmissionPage /> },
    { path: 'admissions/:requestId/emails/:stepKey', element: <EmailPage /> },
    { path: 'me/journey', element: <JourneyPage /> },
    { path: 'me/integration', element: <Navigate to="/me/journey" replace /> },
  ],
  nav: [
    { slot: 'admissions', to: '/admissions', visible: canFollowAdmissions },
    { slot: 'my_journey', to: '/me/journey', useVisible: useHasJourney },
  ],
}
