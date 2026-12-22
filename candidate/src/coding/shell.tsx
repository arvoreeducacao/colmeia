import type { ReactNode } from 'react'
import { say } from '../i18n.js'

export type CodingNav = {
  page: 'interview' | 'prep'
  percent: number
  onGo: (page: 'interview' | 'prep') => void
}

export function CodingShell({
  title,
  nav,
  narrow = false,
  children,
}: {
  title?: string
  nav?: CodingNav
  narrow?: boolean
  children: ReactNode
}) {
  return (
    <div className="k-page">
      {title ? (
        <header className="k-top">
          <p className="k-top-title">
            <strong>{say('Entrevista de código', 'Coding interview')}</strong>
            <span>{title}</span>
          </p>
          {nav ? (
            <nav className="e-seg k-nav" aria-label={say('Partes da entrevista', 'Parts of the interview')}>
              {(['prep', 'interview'] as const).map((page) => (
                <button
                  key={page}
                  type="button"
                  className={nav.page === page ? 'on' : ''}
                  aria-current={nav.page === page ? 'page' : undefined}
                  onClick={() => nav.onGo(page)}
                >
                  {page === 'prep' ? say('Preparação', 'Preparation') : say('Entrevista', 'Interview')}
                  {page === 'prep' ? <span className="k-nav-percent">{nav.percent}%</span> : null}
                </button>
              ))}
            </nav>
          ) : null}
        </header>
      ) : null}
      <main className={narrow ? 'k-main k-narrow' : 'k-main'}>{children}</main>
    </div>
  )
}

export function Notice({
  title,
  busy = false,
  children,
}: {
  title: string
  busy?: boolean
  children: ReactNode
}) {
  return (
    <section className="k-notice">
      <h1>{title}</h1>
      <p className="c-muted" aria-live="polite" aria-busy={busy || undefined}>
        {children}
      </p>
      {busy ? (
        <span className="k-busy" aria-hidden="true">
          <i />
        </span>
      ) : null}
    </section>
  )
}
