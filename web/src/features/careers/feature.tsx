import './careers.css'
import './pages-editor.css'
import { Navigate, useParams } from 'react-router'
import type { Feature } from '../../app/feature.js'
import type { Session } from '../../session/session.js'
import { ApplyPage } from './apply-page.js'
import { CareersPage } from './careers-page.js'
import { PagesEditorPage, pageCodeBase } from './pages-editor.js'
import { PublicOpeningPage } from './public-opening-page.js'

export const canEditPages = (session: Session) =>
  session.roles.some((role) => role === 'people_team' || role === 'admin')

function OldPagesRoute() {
  const { page } = useParams()
  return <Navigate to={page ? `${pageCodeBase}/${page}` : '/settings/public-page'} replace />
}

export const feature: Feature = {
  id: 'careers',
  routes: [
    { path: 'pages', element: <OldPagesRoute /> },
    { path: 'pages/:page', element: <OldPagesRoute /> },
    { path: 'settings/public-page/code', element: <PagesEditorPage /> },
    { path: 'settings/public-page/code/:page', element: <PagesEditorPage /> },
  ],
  publicRoutes: [
    { path: '/careers', element: <CareersPage /> },
    { path: '/careers/:slug', element: <PublicOpeningPage /> },
    { path: '/careers/:slug/apply', element: <ApplyPage /> },
  ],
}
