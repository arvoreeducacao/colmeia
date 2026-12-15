import './careers.css'
import type { Feature } from '../../app/feature.js'
import { ApplyPage } from './apply-page.js'
import { CareersPage } from './careers-page.js'
import { PublicOpeningPage } from './public-opening-page.js'

export const feature: Feature = {
  id: 'careers',
  routes: [],
  publicRoutes: [
    { path: '/careers', element: <CareersPage /> },
    { path: '/careers/:slug', element: <PublicOpeningPage /> },
    { path: '/careers/:slug/apply', element: <ApplyPage /> },
  ],
}
