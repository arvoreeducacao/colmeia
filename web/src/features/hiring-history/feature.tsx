import type { Feature } from '../../app/feature.js'
import { HistoryPage } from './history-page.js'
import { HistoryJobPage } from './job-page.js'
import { HistoryPersonPage } from './person-page.js'
import './hiring-history.css'

export const feature: Feature = {
  id: 'hiring-history',
  routes: [
    { path: 'openings/history', element: <HistoryPage /> },
    { path: 'openings/history/people/:applicationId', element: <HistoryPersonPage /> },
    { path: 'openings/history/:jobId', element: <HistoryJobPage /> },
    { path: 'openings/history/:jobId/people/:applicationId', element: <HistoryPersonPage /> },
  ],
}
