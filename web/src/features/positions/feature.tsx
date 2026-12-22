import type { Feature } from '../../app/feature.js'
import { MergePage } from './merge-page.js'
import { PositionsPage } from './positions-page.js'
import './positions.css'

export const feature: Feature = {
  id: 'positions',
  routes: [
    { path: 'settings/positions', element: <PositionsPage /> },
    { path: 'settings/positions/merge', element: <MergePage /> },
  ],
}
