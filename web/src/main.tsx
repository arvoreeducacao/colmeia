import '@fontsource-variable/instrument-sans'
import './styles/enxame.css'
import './ui/ui.css'
import './shell/shell.css'
import './sign-in/sign-in.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/app.js'
import { features } from './app/features.js'
import { fixtureSession } from './session/fixture-session.js'
import { createSessionLoader } from './session/session.js'

const loadSession = createSessionLoader({ fallback: import.meta.env.DEV ? () => fixtureSession : undefined })

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App features={features} loadSession={loadSession} />
    </StrictMode>,
  )
}
