import '@fontsource-variable/instrument-sans'
import '../../web/src/styles/colmeia.css'
import '../../web/src/ui/ui.css'
import './candidate.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { isCodingToken, tokenFromPath } from './api.js'
import { CallPage } from './call-page.js'
import { CodingPage } from './coding-page.js'

const root = document.getElementById('root')
const token = tokenFromPath(window.location.pathname)
if (root) {
  createRoot(root).render(
    <StrictMode>
      {token && isCodingToken(token) ? (
        <CodingPage token={token} />
      ) : token ? (
        <CallPage token={token} />
      ) : (
        <main className="c-page">
          <div className="c-column">
            <section className="c-card">
              <h1>Este link está incompleto</h1>
              <p className="c-muted">Abra de novo o link que chegou na mensagem.</p>
            </section>
          </div>
        </main>
      )}
    </StrictMode>,
  )
}
