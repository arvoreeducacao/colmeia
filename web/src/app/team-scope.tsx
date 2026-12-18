import { createContext, type ReactNode, useContext, useMemo } from 'react'
import { Navigate, useLocation, useParams } from 'react-router'
import type { Role } from '../../../src/core/types.js'
import type { Session } from '../session/session.js'
import { SessionProvider, useSession } from '../session/session-context.js'

export type ViewScope = 'all' | 'team'

const ScopeContext = createContext<ViewScope>('all')

const companyRoles: readonly Role[] = ['people_team', 'admin']

export function asLeader(session: Session): Session {
  return { ...session, roles: session.roles.filter((role) => !companyRoles.includes(role)) }
}

export function TeamScope({ children }: { children: ReactNode }) {
  const session = useSession()
  const leader = useMemo(() => asLeader(session), [session])
  return (
    <ScopeContext.Provider value="team">
      <SessionProvider session={leader}>{children}</SessionProvider>
    </ScopeContext.Provider>
  )
}

export const useViewScope = (): ViewScope => useContext(ScopeContext)

export const withScope = (path: string, scope: ViewScope): string =>
  scope === 'team' ? `${path}${path.includes('?') ? '&' : '?'}scope=team` : path

export function fillPath(pattern: string, params: Readonly<Record<string, string | undefined>>): string {
  return pattern.replace(/:([A-Za-z]+)/g, (_, key: string) => encodeURIComponent(params[key] ?? ''))
}

export function TeamRedirect({
  stay,
  to,
  children,
}: {
  stay: (session: Session) => boolean
  to: string
  children: ReactNode
}) {
  const session = useSession()
  const params = useParams()
  const location = useLocation()
  if (stay(session)) return children
  return <Navigate to={`${fillPath(to, params)}${location.search}`} replace />
}
