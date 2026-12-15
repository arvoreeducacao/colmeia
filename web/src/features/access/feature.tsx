import type { Feature } from '../../app/feature.js'
import { AccessPage } from './access-page.js'
import './access.css'

export const feature: Feature = {
  id: 'access',
  routes: [{ path: 'access', element: <AccessPage /> }],
  nav: [{ slot: 'access', to: '/access' }],
}
