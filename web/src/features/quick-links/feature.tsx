import type { Feature } from '../../app/feature.js'
import { QuickLinksPage } from './links-page.js'
import '../recruiting/my-openings.css'
import './quick-links.css'

export const feature: Feature = {
  id: 'quick-links',
  routes: [{ path: 'settings/links', element: <QuickLinksPage /> }],
}
