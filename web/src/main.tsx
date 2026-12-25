import '@fontsource-variable/figtree'
import '@fontsource-variable/jetbrains-mono'
import './styles/cera-colors.css'
import './styles/cera-theme.css'
import './styles/colmeia.css'
import './ui/ui.css'
import './ui/form-controls.css'
import './ui/skeleton.css'
import './ui/ai.css'
import './ui/ask-list.css'
import './shell/shell.css'
import './sign-in/sign-in.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/app.js'
import { loadedBuild, watchAssetFailures } from './app/build.js'
import { features } from './app/features.js'
import { recordThisReload } from './app/reload-record.js'
import { createSessionLoader } from './session/session.js'
import { listenResultKeys } from './ui/result-keys.js'

const loadSession = createSessionLoader({
  fallback: import.meta.env.DEV
    ? async () => (await import('./session/fixture-session.js')).fixtureSession
    : undefined,
})

watchAssetFailures()
listenResultKeys(document)
if (!import.meta.env.DEV) recordThisReload(loadedBuild())

const root = document.getElementById('root')
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App features={features} loadSession={loadSession} />
    </StrictMode>,
  )
}
