import './recruiting.css'
import { useCallback } from 'react'
import type { Feature } from '../../app/feature.js'
import { ApplicationPage } from './application-page.js'
import { AssessmentsPage } from './assessments-page.js'
import { ChallengesPage } from './challenges-page.js'
import { CodingPage } from './coding-page.js'
import { SettingsPage } from './guidance.js'
import { LiveRoomPage } from './live-room-page.js'
import { mailboxHomeRedirect } from './mailbox.js'
import { OpeningPage } from './opening-page.js'
import { OpeningRequestPage } from './opening-request.js'
import { OpeningsPage } from './openings-page.js'
import { PrepKitPage } from './prep-kit-page.js'
import { useRecruiting } from './recruiting-context.js'
import { RejectionsPage } from './rejections-page.js'
import { SalesCallPage } from './sales-call-page.js'
import { ScenariosPage } from './scenarios-page.js'
import { SetupPage } from './setup-page.js'
import { TalentPoolPage } from './talent-pool-page.js'
import { useLoader } from './use-loader.js'
import { WritingLibraryPage } from './writing-library-page.js'

function useOpenOpeningsBadge(): number | undefined {
  const { client } = useRecruiting()
  const load = useCallback(() => client.listOpenings('open'), [client])
  const { state } = useLoader(load)
  return state.status === 'ready' ? state.data.counts.open : undefined
}

export const feature: Feature = {
  id: 'recruiting',
  routes: [
    { path: 'openings', element: <OpeningsPage /> },
    { path: 'openings/new', element: <OpeningRequestPage /> },
    { path: 'openings/settings', element: <SettingsPage /> },
    { path: 'openings/talent-pool', element: <TalentPoolPage /> },
    { path: 'openings/:openingId', element: <OpeningPage /> },
    { path: 'openings/:openingId/setup', element: <SetupPage /> },
    { path: 'openings/:openingId/rejections', element: <RejectionsPage /> },
    { path: 'openings/:openingId/applications/:applicationId', element: <ApplicationPage /> },
    {
      path: 'openings/:openingId/applications/:applicationId/calls/:trialId',
      element: <SalesCallPage />,
    },
    {
      path: 'openings/:openingId/applications/:applicationId/coding/:trialId',
      element: <CodingPage />,
    },
    { path: 'assessments', element: <AssessmentsPage /> },
    { path: 'assessments/sales-call', element: <ScenariosPage /> },
    { path: 'assessments/writing', element: <WritingLibraryPage /> },
    { path: 'assessments/coding', element: <ChallengesPage /> },
    { path: 'assessments/coding/live/:sessionId', element: <LiveRoomPage /> },
    { path: 'assessments/coding/prep', element: <PrepKitPage /> },
  ],
  nav: [
    { slot: 'openings', to: '/openings', useBadge: useOpenOpeningsBadge },
    { slot: 'assessments', to: '/assessments' },
  ],
  homeRedirect: mailboxHomeRedirect,
}
