import type { Feature } from '../../app/feature.js'
import { managesEmployerBrand } from './api.js'
import { EmployerBrandPage } from './employer-brand-page.js'
import './employer-brand.css'

export const feature: Feature = {
  id: 'employer-brand',
  routes: [{ path: 'employer-brand', element: <EmployerBrandPage /> }],
  nav: [{ slot: 'employer_brand', to: '/employer-brand', visible: managesEmployerBrand }],
}
