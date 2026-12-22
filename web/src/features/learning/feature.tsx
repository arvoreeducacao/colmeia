import { Navigate } from 'react-router'
import { useResource } from '../../api/use-resource.js'
import type { Feature } from '../../app/feature.js'
import type { Session } from '../../session/session.js'
import { loadMine } from './api.js'
import { AssistantPage } from './assistant-page.js'
import { BuildPage } from './build-page.js'
import { CertificatePage } from './certificate-page.js'
import { ContentPage } from './content-page.js'
import { EmailBoardPage } from './email-board-page.js'
import { LessonPage } from './lesson-page.js'
import { MyTracksPage } from './my-tracks-page.js'
import { PreviewLessonPage, PreviewPage } from './preview-page.js'
import { SecurityQuestionsPage } from './security-questions-page.js'
import { SurveyPage } from './survey-page.js'
import { TrackEditorPage } from './track-editor-page.js'
import { TrackPage, TracksPage } from './tracks-page.js'
import { TrainingPage } from './training-page.js'
import { PersonViewsPage } from './views-page.js'
import './learning.css'

export const canManageTracks = (session: Session) =>
  session.roles.some((role) => role === 'people_team' || role === 'admin')

function useWaitingTracksBadge(): number | undefined {
  const resource = useResource(loadMine)
  return resource.status === 'ready' ? resource.data.waiting : undefined
}

export const feature: Feature = {
  id: 'learning',
  routes: [
    { path: 'tracks', element: <TracksPage /> },
    { path: 'tracks/new', element: <TrackEditorPage /> },
    { path: 'tracks/:trackId', element: <TrackPage /> },
    { path: 'tracks/:trackId/edit', element: <TrackEditorPage /> },
    { path: 'tracks/:trackId/build', element: <BuildPage /> },
    { path: 'tracks/:trackId/preview', element: <PreviewPage /> },
    { path: 'tracks/:trackId/preview/lessons/:lessonId', element: <PreviewLessonPage /> },
    { path: 'tracks/:trackId/surveys/:lessonId', element: <SurveyPage /> },
    { path: 'tracks/:trackId/questions', element: <SecurityQuestionsPage /> },
    { path: 'tracks/:trackId/emails', element: <EmailBoardPage /> },
    { path: 'tracks/:trackId/baits', element: <Navigate to="../emails" relative="path" replace /> },
    { path: 'tracks/:trackId/content', element: <ContentPage /> },
    { path: 'tracks/:trackId/people', element: <TrainingPage /> },
    { path: 'tracks/:trackId/people/:personId', element: <PersonViewsPage /> },
    { path: 'tracks/:trackId/people/:personId/certificate', element: <CertificatePage /> },
    { path: 'me/tracks/:trackId/team', element: <TrainingPage scope="team" /> },
    {
      path: 'me/tracks/:trackId/team/:personId/certificate',
      element: <CertificatePage scope="team" />,
    },
    { path: 'me/tracks', element: <MyTracksPage /> },
    { path: 'me/tracks/:trackId/lessons/:lessonId', element: <LessonPage /> },
    { path: 'me/tracks/:trackId/assistant', element: <AssistantPage /> },
    { path: 'me/tracks/:trackId/time', element: <PersonViewsPage own /> },
    { path: 'me/tracks/:trackId/certificate', element: <CertificatePage /> },
  ],
  nav: [
    { slot: 'tracks', to: '/tracks', visible: canManageTracks },
    { slot: 'my_tracks', to: '/me/tracks', useBadge: useWaitingTracksBadge },
  ],
}
