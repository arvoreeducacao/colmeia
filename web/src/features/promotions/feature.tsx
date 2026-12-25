import type { Feature } from '../../app/feature.js'
import { canFollowAdmissions } from '../admission/access.js'
import { PromotionPage } from './promotion-page.js'
import { PromotionsPage } from './promotions-page.js'
import '../admission/admission.css'
import './promotions.css'

export const feature: Feature = {
  id: 'promotions',
  routes: [
    { path: 'promotions', element: <PromotionsPage /> },
    { path: 'promotions/:requestId', element: <PromotionPage /> },
  ],
  nav: [{ slot: 'positions', to: '/promotions', visible: canFollowAdmissions }],
}
