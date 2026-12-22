import type { Feature } from '../../app/feature.js'
import { AccessPage } from './access-page.js'
import { SystemPage } from './system-page.js'
import { SystemsPage } from './systems-page.js'
import { UnregisteredPage } from './unregistered-page.js'
import './access.css'

export const feature: Feature = {
  id: 'access',
  routes: [
    { path: 'access', element: <AccessPage /> },
    { path: 'access/unregistered', element: <UnregisteredPage /> },
    { path: 'access/systems', element: <SystemsPage /> },
    { path: 'access/systems/:systemId', element: <SystemPage /> },
  ],
  nav: [
    { slot: 'access', to: '/access' },
    { slot: 'access_systems', to: '/access/systems' },
  ],
}
