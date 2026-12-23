import './org.css'
import './office.css'
import './plan-editor.css'
import type { Feature } from '../../app/feature.js'
import { MyOfficePage, OfficePage } from './office-page.js'
import { OrgChartPage } from './org-chart-page.js'
import { PlanEditorPage } from './plan-editor-page.js'

export const feature: Feature = {
  id: 'org',
  routes: [
    { path: 'org-chart', element: <OrgChartPage /> },
    { path: 'office', element: <OfficePage /> },
    { path: 'office/plan', element: <PlanEditorPage /> },
    { path: 'me/office', element: <MyOfficePage /> },
  ],
  nav: [
    { slot: 'org_chart', to: '/org-chart' },
    { slot: 'office', to: '/office' },
    { slot: 'my_office', to: '/me/office' },
  ],
}
