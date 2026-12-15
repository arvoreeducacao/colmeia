import './careers.css'
import './pages-editor.css'
import type { Feature } from '../../app/feature.js'
import type { Session } from '../../session/session.js'
import { ApplyPage } from './apply-page.js'
import { CareersPage } from './careers-page.js'
import { PagesEditorPage } from './pages-editor.js'
import { PublicOpeningPage } from './public-opening-page.js'

export const canEditPages = (session: Session) =>
  session.roles.some((role) => role === 'people_team' || role === 'admin')

export const feature: Feature = {
  id: 'careers',
  routes: [
    { path: 'pages', element: <PagesEditorPage /> },
    { path: 'pages/:page', element: <PagesEditorPage /> },
  ],
  nav: [{ slot: 'pages', to: '/pages', visible: canEditPages }],
  publicRoutes: [
    { path: '/careers', element: <CareersPage /> },
    { path: '/careers/:slug', element: <PublicOpeningPage /> },
    { path: '/careers/:slug/apply', element: <ApplyPage /> },
  ],
}
