import type { Feature } from '../../app/feature.js'
import { readsIndicators } from './api.js'
import { IndicatorsPage } from './indicators-page.js'
import './indicators.css'

export const feature: Feature = {
  id: 'indicators',
  routes: [{ path: 'indicators', element: <IndicatorsPage /> }],
  nav: [{ slot: 'indicators', to: '/indicators', visible: readsIndicators }],
}
