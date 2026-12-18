import type { Feature } from '../../app/feature.js'
import { canFollowAdmissions } from '../admission/access.js'
import { OffboardingPage } from './offboarding-page.js'
import { OffboardingsPage } from './offboardings-page.js'
import '../admission/admission.css'
import './offboarding.css'

export const feature: Feature = {
  id: 'offboarding',
  routes: [
    { path: 'offboardings', element: <OffboardingsPage /> },
    { path: 'offboardings/:requestId', element: <OffboardingPage /> },
  ],
  nav: [{ slot: 'offboardings', to: '/offboardings', visible: canFollowAdmissions }],
}
