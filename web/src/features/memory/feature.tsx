import type { Feature } from '../../app/feature.js'
import { MemoryPage } from './memory-page.js'
import './memory.css'

export const feature: Feature = {
  id: 'memory',
  routes: [{ path: 'me/memory', element: <MemoryPage /> }],
  nav: [{ slot: 'my_memory', to: '/me/memory' }],
}
