import type { Feature } from '../../app/feature.js'
import { AccessPage } from './access-page.js'
import { SystemsPage } from './systems-page.js'
import './access.css'

export const feature: Feature = {
  id: 'access',
  routes: [
    { path: 'access', element: <AccessPage /> },
    { path: 'access/systems', element: <SystemsPage /> },
  ],
  nav: [
    { slot: 'access', to: '/access' },
    { slot: 'access_systems', to: '/access/systems' },
  ],
}
