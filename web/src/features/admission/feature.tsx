import type { Feature } from '../../app/feature.js'
import type { Session } from '../../session/session.js'
import { AdmissionPage } from './admission-page.js'
import { AdmissionsPage } from './admissions-page.js'
import { JourneyPage } from './journey-page.js'
import './admission.css'

export const canRunAdmissions = (session: Session) =>
  session.roles.some((role) => role === 'people_team' || role === 'admin')

const integrationDays = 45

export function inIntegration(session: Session, today: Date = new Date()): boolean {
  if (session.person.status === 'onboarding') return true
  const start = session.person.startDate
  if (!start) return false
  const days = (today.getTime() - new Date(`${start}T12:00:00Z`).getTime()) / 86_400_000
  return days >= -1 && days <= integrationDays
}

export const feature: Feature = {
  id: 'admission',
  routes: [
    { path: 'admissions', element: <AdmissionsPage /> },
    { path: 'admissions/:requestId', element: <AdmissionPage /> },
    { path: 'me/integration', element: <JourneyPage /> },
  ],
  nav: [
    { slot: 'admissions', to: '/admissions', visible: canRunAdmissions },
    { slot: 'my_integration', to: '/me/integration', visible: (session) => inIntegration(session) },
  ],
}
