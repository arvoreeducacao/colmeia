import type { Feature } from '../../app/feature.js'
import { PositionsPage } from './positions-page.js'
import './positions.css'

export const feature: Feature = {
  id: 'positions',
  routes: [{ path: 'settings/positions', element: <PositionsPage /> }],
}
