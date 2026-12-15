import { createContext, type ReactNode, useContext } from 'react'
import type { Nav } from './nav.js'

const NavContext = createContext<Nav | null>(null)

export function NavProvider({ nav, children }: { nav: Nav; children: ReactNode }) {
  return <NavContext.Provider value={nav}>{children}</NavContext.Provider>
}

export function useNav(): Nav {
  const nav = useContext(NavContext)
  if (!nav) throw new Error('useNav must be used inside NavProvider')
  return nav
}
