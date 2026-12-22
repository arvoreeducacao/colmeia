import type { Feature } from '../../app/feature.js'
import { OwnExitPage } from './own-exit-page.js'
import './own-exit.css'

export const feature: Feature = {
  id: 'own-exit',
  routes: [{ path: 'me/exit', element: <OwnExitPage /> }],
}
