import type { Feature } from '../../app/feature.js'
import { canFollowAdmissions } from '../admission/access.js'
import { ExitEmailPage } from './exit-email-page.js'
import { LeaverFilesPage } from './files-page.js'
import { ExitNumbersPage } from './numbers-page.js'
import { OffboardingPage } from './offboarding-page.js'
import { OffboardingsPage } from './offboardings-page.js'
import { OldReasonsPage } from './old-reasons-page.js'
import { ExitReasonsPage } from './reasons-page.js'
import { ExitTalkPage } from './talk-page.js'
import '../admission/admission.css'
import '../indicators/indicators.css'
import './offboarding.css'

export const feature: Feature = {
  id: 'offboarding',
  routes: [
    { path: 'offboardings', element: <OffboardingsPage /> },
    { path: 'offboardings/numbers', element: <ExitNumbersPage /> },
    { path: 'offboardings/settings', element: <ExitReasonsPage /> },
    { path: 'offboardings/settings/old-reasons', element: <OldReasonsPage /> },
    { path: 'offboardings/:requestId', element: <OffboardingPage /> },
    { path: 'offboardings/:requestId/emails/:stepKey', element: <ExitEmailPage /> },
    { path: 'offboardings/:requestId/talk', element: <ExitTalkPage /> },
    { path: 'offboardings/:requestId/files', element: <LeaverFilesPage /> },
  ],
  nav: [{ slot: 'offboardings', to: '/offboardings', visible: canFollowAdmissions }],
}
