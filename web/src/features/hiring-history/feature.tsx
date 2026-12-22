import type { Feature } from '../../app/feature.js'
import { HistoryPage } from './history-page.js'
import { HistoryJobPage } from './job-page.js'
import './hiring-history.css'

export const feature: Feature = {
  id: 'hiring-history',
  routes: [
    { path: 'openings/history', element: <HistoryPage /> },
    { path: 'openings/history/:jobId', element: <HistoryJobPage /> },
  ],
}
