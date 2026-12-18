import './referrals.css'
import type { Feature } from '../../app/feature.js'
import { MyReferralsPage } from './my-referrals-page.js'

export const feature: Feature = {
  id: 'referrals',
  routes: [
    { path: 'me/referrals', element: <MyReferralsPage /> },
    { path: 'me/referrals/new', element: <MyReferralsPage /> },
  ],
  nav: [{ slot: 'my_referrals', to: '/me/referrals' }],
}
