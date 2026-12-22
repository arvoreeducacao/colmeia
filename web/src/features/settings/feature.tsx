import { Navigate } from 'react-router'
import type { Feature } from '../../app/feature.js'
import type { Session } from '../../session/session.js'
import { StandoutSettingsPage } from '../standout/settings-page.js'
import { AgentsPage } from './agents-page.js'
import { PublicPagePage } from './public-page.js'
import { SettingsPage } from './settings-page.js'
import './settings.css'

export const canManageFlows = (session: Session) =>
  session.roles.some((role) => role === 'people_team' || role === 'admin')

export const feature: Feature = {
  id: 'settings',
  routes: [
    { path: 'settings', element: <Navigate to="/settings/flows" replace /> },
    { path: 'settings/flows', element: <SettingsPage /> },
    { path: 'settings/agents', element: <AgentsPage /> },
    { path: 'settings/standout', element: <StandoutSettingsPage /> },
    { path: 'settings/public-page', element: <PublicPagePage /> },
  ],
  nav: [{ slot: 'settings', to: '/settings', visible: canManageFlows }],
}
