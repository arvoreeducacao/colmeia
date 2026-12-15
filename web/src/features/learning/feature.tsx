import { useResource } from '../../api/use-resource.js'
import type { Feature } from '../../app/feature.js'
import type { Session } from '../../session/session.js'
import { loadMine } from './api.js'
import { LessonPage } from './lesson-page.js'
import { MyTracksPage } from './my-tracks-page.js'
import { TracksPage } from './tracks-page.js'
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
    { path: 'me/tracks', element: <MyTracksPage /> },
    { path: 'me/tracks/:trackId/lessons/:lessonId', element: <LessonPage /> },
  ],
  nav: [
    { slot: 'tracks', to: '/tracks', visible: canManageTracks },
    { slot: 'my_tracks', to: '/me/tracks', useBadge: useWaitingTracksBadge },
  ],
}
