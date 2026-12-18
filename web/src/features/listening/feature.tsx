import { useResource } from '../../api/use-resource.js'
import type { Feature } from '../../app/feature.js'
import { hasPeopleOpsAccess, type Session } from '../../session/session.js'
import { loadReports } from './api.js'
import { CasePage } from './cases.js'
import { InboxPage } from './inbox-page.js'
import { RecipientsPage } from './recipients-page.js'
import { RecoveryPage, RecoverySetupPage } from './recovery-pages.js'
import { ReportPage } from './report-page.js'
import { needsAnswer } from './view.js'
import './listening.css'
import './vault.css'

export const receivesReports = (session: Session) => session.roles.includes('listening_recipient')

function useReportsToAnswer(): number | undefined {
  const resource = useResource(loadReports)
  if (resource.status !== 'ready') return undefined
  return resource.data.filter(needsAnswer).length
}

export const feature: Feature = {
  id: 'listening',
  routes: [
    { path: 'listening', element: <InboxPage /> },
    { path: 'listening/reports/:reportId', element: <ReportPage /> },
    { path: 'listening/cases/:caseId', element: <CasePage /> },
    { path: 'listening/recovery', element: <RecoveryPage /> },
    { path: 'listening/recovery/setup', element: <RecoverySetupPage /> },
    { path: 'settings/listening', element: <RecipientsPage /> },
  ],
  nav: [
    {
      slot: 'listening',
      to: '/listening',
      visible: (session) => receivesReports(session) && hasPeopleOpsAccess(session),
      useBadge: useReportsToAnswer,
    },
    {
      slot: 'my_listening',
      to: '/listening',
      visible: (session) => receivesReports(session) && !hasPeopleOpsAccess(session),
      useBadge: useReportsToAnswer,
    },
  ],
}
