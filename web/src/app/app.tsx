import { WarningCircle } from '@phosphor-icons/react'
import { useMemo } from 'react'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { useResource } from '../api/use-resource.js'
import type { Session, SessionLoader } from '../session/session.js'
import { SessionProvider } from '../session/session-context.js'
import { BrandMark } from '../shell/brand-mark.js'
import { messages } from '../shell/messages.js'
import { Button } from '../ui/button.js'
import { EmptyState } from '../ui/empty-state.js'
import { Skeleton } from '../ui/skeleton.js'
import type { Feature } from './feature.js'
import { signedInRoutes, signedOutRoutes, trainingOnlyRoutes } from './routes.js'

function SignedIn({ session, features }: { session: Session; features: readonly Feature[] }) {
  const router = useMemo(
    () => createBrowserRouter(session.trainingOnly ? trainingOnlyRoutes(features) : signedInRoutes(features)),
    [features, session.trainingOnly],
  )
  return (
    <SessionProvider session={session}>
      <RouterProvider router={router} />
    </SessionProvider>
  )
}

function SignedOut({ features }: { features: readonly Feature[] }) {
  const router = useMemo(() => createBrowserRouter(signedOutRoutes(features)), [features])
  return <RouterProvider router={router} />
}

export function App({ features, loadSession }: { features: readonly Feature[]; loadSession: SessionLoader }) {
  const session = useResource(loadSession)
  if (session.status === 'loading') {
    if (isPublicPath(window.location.pathname)) return null
    return (
      <>
        <Skeleton shape="shell" label={messages.loading} />
        <span className="app-opening">
          <BrandMark drawing />
        </span>
      </>
    )
  }
  if (session.status === 'error') {
    return (
      <main className="app-error">
        <EmptyState
          icon={WarningCircle}
          title={messages.loadError.title}
          text={messages.loadError.text}
          action={<Button onClick={() => window.location.reload()}>{messages.loadError.retry}</Button>}
        />
      </main>
    )
  }
  if (!session.data) return <SignedOut features={features} />
  return <SignedIn session={session.data} features={features} />
}

export function isPublicPath(path: string): boolean {
  return path === '/careers' || path.startsWith('/careers/')
}
