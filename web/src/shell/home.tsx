import { Plant } from '@phosphor-icons/react'
import { Navigate } from 'react-router'
import { useSession } from '../session/session-context.js'
import { EmptyState } from '../ui/empty-state.js'
import { messages } from './messages.js'
import { homePath } from './nav.js'
import { useNav } from './nav-context.js'
import { PageHeader } from './page-header.js'

export function Home() {
  const nav = useNav()
  const session = useSession()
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
