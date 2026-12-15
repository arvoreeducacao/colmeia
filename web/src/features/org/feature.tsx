import './org.css'
import type { Feature } from '../../app/feature.js'
import { OrgChartPage } from './org-chart-page.js'

export const feature: Feature = {
  id: 'org',
  routes: [{ path: 'org-chart', element: <OrgChartPage /> }],
  nav: [{ slot: 'org_chart', to: '/org-chart' }],
}
