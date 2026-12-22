import { List, X } from '@phosphor-icons/react'
import { useEffect, useMemo, useState } from 'react'
import { Outlet, useLocation, useNavigate } from 'react-router'
import { useStaleBuild } from '../app/build.js'
import type { Feature } from '../app/feature.js'
import { reloadForNewVersion } from '../app/reload-record.js'
import { signOut } from '../session/session.js'
import { useSession } from '../session/session-context.js'
import { signInHref, useSessionEnded } from '../session/session-end.js'
import { Button } from '../ui/button.js'
import { BrandMark } from './brand-mark.js'
import { messages } from './messages.js'
import {
  accountItems,
  activeNavItem,
  availableModes,
  buildNav,
  defaultMode,
  modeHome,
  type NavMode,
  navItems,
} from './nav.js'
import { NavProvider } from './nav-context.js'
import { NavCountsProvider } from './nav-counts.js'
import { Sidebar } from './sidebar.js'

const sidebarId = 'colmeia-sidebar'

export function Shell({ features }: { features: readonly Feature[] }) {
  const session = useSession()
  const nav = useMemo(() => buildNav(features, session), [features, session])
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const active = activeNavItem(nav, pathname)
  const [chosenMode, setChosenMode] = useState<NavMode>(active?.mode ?? defaultMode(session))
  const [menuOpen, setMenuOpen] = useState(false)
  const mode = active?.mode ?? chosenMode
  const counted = useMemo(() => [...new Set([...navItems(nav, mode), ...accountItems(nav)])], [nav, mode])
  const landing = availableModes(session).some((candidate) => modeHome(nav, candidate) === pathname)

  useEffect(() => {
    if (active) setChosenMode(active.mode)
  }, [active])

  useEffect(() => {
    if (pathname) setMenuOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!menuOpen) return
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) setMenuOpen(false)
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [menuOpen])

  const changeMode = (next: NavMode) => {
    setChosenMode(next)
    const home = modeHome(nav, next)
    if (home) navigate(home)
  }

  const leave = () => {
    signOut().finally(() => window.location.assign('/sign-in'))
  }

  return (
    <NavProvider nav={nav}>
      <NavCountsProvider items={counted}>
        <div className="app" data-menu={menuOpen ? 'open' : 'closed'}>
          <a className="skip-link" href="#content">
            {messages.skipToContent}
          </a>
          <header className="app-top">
            <span className="sb-ws">
              <BrandMark />
              {messages.brand}
            </span>
            <button
              type="button"
              className="e-btn e-btn-quiet app-menu-button"
              aria-expanded={menuOpen}
              aria-controls={sidebarId}
              aria-label={menuOpen ? messages.closeMenu : messages.openMenu}
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? <X aria-hidden="true" /> : <List aria-hidden="true" />}
            </button>
          </header>
          <Sidebar
            id={sidebarId}
            nav={nav}
            mode={mode}
            active={active}
            session={session}
            onModeChange={changeMode}
            onSignOut={leave}
          />
          <button
            type="button"
            className="app-scrim"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => setMenuOpen(false)}
          />
          <main id="content" className="main" tabIndex={-1}>
            <SessionEndedNotice />
            <NewVersionNotice />
            {landing ? <HomeNotices features={features} /> : null}
            <Outlet key={pathname} />
          </main>
        </div>
      </NavCountsProvider>
    </NavProvider>
  )
}

export function NewVersionBar() {
  return (
    <div className="app-new-version" role="status">
      <span>{messages.newVersion.text}</span>
      <Button variant="primary" size="sm" onClick={() => reloadForNewVersion()}>
        {messages.newVersion.reload}
      </Button>
    </div>
  )
}

export function SessionEndedBar({ href }: { href: string }) {
  return (
    <div className="app-new-version" role="alert">
      <span>{messages.sessionEnded.text}</span>
      <a className="e-btn e-btn-primary e-btn-sm" href={href}>
        {messages.sessionEnded.signIn}
      </a>
    </div>
  )
}

function SessionEndedNotice() {
  const location = useLocation()
  return useSessionEnded() ? <SessionEndedBar href={signInHref(location)} /> : null
}

function NewVersionNotice() {
  return useStaleBuild() ? <NewVersionBar /> : null
}

export function HomeNotices({ features }: { features: readonly Feature[] }) {
  return features.map(({ id, homeNotice: Notice }) => (Notice ? <Notice key={id} /> : null))
}
