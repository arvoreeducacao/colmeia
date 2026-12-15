import './org.css'
import './office.css'
import type { Feature } from '../../app/feature.js'
import { OfficePage } from './office-page.js'
import { OrgChartPage } from './org-chart-page.js'

export const feature: Feature = {
  id: 'org',
  routes: [
    { path: 'org-chart', element: <OrgChartPage /> },
    { path: 'office', element: <OfficePage /> },
  ],
  nav: [
    { slot: 'org_chart', to: '/org-chart' },
    { slot: 'office', to: '/office' },
  ],
}
