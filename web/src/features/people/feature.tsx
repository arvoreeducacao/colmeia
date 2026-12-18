import './people.css'
import type { Feature } from '../../app/feature.js'
import { leadsSomeone } from '../../session/session.js'
import { MyTeamPage } from './my-team-page.js'
import { PeoplePage } from './people-page.js'
import { PersonPage } from './person-page.js'

export const feature: Feature = {
  id: 'people',
  routes: [
    { path: 'people', element: <PeoplePage /> },
    { path: 'people/:personId', element: <PersonPage /> },
    { path: 'me/team', element: <MyTeamPage /> },
  ],
  nav: [
    { slot: 'people', to: '/people' },
    { slot: 'my_team', to: '/me/team', visible: leadsSomeone },
  ],
}
