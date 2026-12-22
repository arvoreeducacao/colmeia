import { createContext, type ReactNode, useContext } from 'react'
import { activeNavItem, type Nav } from './nav.js'

export const NavContext = createContext<Nav | null>(null)

export function NavProvider({ nav, children }: { nav: Nav; children: ReactNode }) {
  return <NavContext.Provider value={nav}>{children}</NavContext.Provider>
}

export function useNav(): Nav {
  const nav = useContext(NavContext)
  if (!nav) throw new Error('useNav must be used inside NavProvider')
  return nav
}

export function useOpensInPeopleOps(to: string): boolean {
  const nav = useContext(NavContext)
  return nav !== null && activeNavItem(nav, to)?.mode === 'people_ops'
}
