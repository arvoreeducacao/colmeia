import type { Feature } from '../../app/feature.js'
import type { Session } from '../../session/session.js'
import { AdmissionPage } from './admission-page.js'
import { AdmissionsPage } from './admissions-page.js'
import './admission.css'

export const canRunAdmissions = (session: Session) =>
  session.roles.some((role) => role === 'people_team' || role === 'admin')

export const feature: Feature = {
  id: 'admission',
  routes: [
    { path: 'admissions', element: <AdmissionsPage /> },
    { path: 'admissions/:requestId', element: <AdmissionPage /> },
  ],
  nav: [{ slot: 'admissions', to: '/admissions', visible: canRunAdmissions }],
}
