import { Plant } from '@phosphor-icons/react'
import { Navigate, useLocation } from 'react-router'
import type { Feature } from '../app/feature.js'
import { useSession } from '../session/session-context.js'
import { EmptyState } from '../ui/empty-state.js'
import { messages } from './messages.js'
import { homePath } from './nav.js'
import { useNav } from './nav-context.js'
import { PageHeader } from './page-header.js'

export function homeRedirect(features: readonly Feature[], search: string): string | null {
  for (const feature of features) {
    const target = feature.homeRedirect?.(search)
    if (target) return target
  }
  return null
}

export function Home({ features = [] }: { features?: readonly Feature[] }) {
  const nav = useNav()
  const session = useSession()
  const { search } = useLocation()
  const redirected = homeRedirect(features, search)
  if (redirected) return <Navigate to={redirected} replace />
  const home = homePath(nav, session)
  if (home) return <Navigate to={home} replace />
  return (
    <>
      <PageHeader title={messages.brand} />
      <div className="e-body">
        <EmptyState icon={Plant} title={messages.empty.title} text={messages.empty.text} />
      </div>
    </>
  )
}
