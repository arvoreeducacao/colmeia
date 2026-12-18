import type { Feature } from '../../app/feature.js'
import type { Session } from '../../session/session.js'
import { AdmissionPage } from './admission-page.js'
import { AdmissionsPage } from './admissions-page.js'
import { JourneyPage } from './journey-page.js'
import './admission.css'

export const canRunAdmissions = (session: Session) =>
  session.roles.some((role) => role === 'people_team' || role === 'admin')

export const canFollowAdmissions = (session: Session) =>
  canRunAdmissions(session) || session.roles.includes('payroll')

export const onJourney = (session: Session) => session.journey === true

export const feature: Feature = {
  id: 'admission',
  routes: [
    { path: 'admissions', element: <AdmissionsPage /> },
    { path: 'admissions/:requestId', element: <AdmissionPage /> },
    { path: 'me/integration', element: <JourneyPage /> },
  ],
  nav: [
    { slot: 'admissions', to: '/admissions', visible: canFollowAdmissions },
    { slot: 'my_integration', to: '/me/integration', visible: onJourney },
  ],
}
