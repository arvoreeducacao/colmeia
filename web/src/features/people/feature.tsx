import './people.css'
import type { Feature } from '../../app/feature.js'
import { PeoplePage } from './people-page.js'
import { PersonPage } from './person-page.js'

export const feature: Feature = {
  id: 'people',
  routes: [
    { path: 'people', element: <PeoplePage /> },
    { path: 'people/:personId', element: <PersonPage /> },
  ],
  nav: [{ slot: 'people', to: '/people' }],
}
