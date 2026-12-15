import { renderToStaticMarkup } from 'react-dom/server'
import { createMemoryRouter, RouterProvider } from 'react-router'
import type { Session } from '../session/session.js'
import { SessionProvider } from '../session/session-context.js'
import type { Feature } from './feature.js'
import { signedInRoutes, signedOutRoutes } from './routes.js'

export function renderSignedIn(path: string, session: Session, features: readonly Feature[]): string {
  const router = createMemoryRouter(signedInRoutes(features), { initialEntries: [path] })
  return renderToStaticMarkup(
    <SessionProvider session={session}>
      <RouterProvider router={router} />
    </SessionProvider>,
  )
}

export function renderSignedOut(path: string, features: readonly Feature[] = []): string {
  const router = createMemoryRouter(signedOutRoutes(features), { initialEntries: [path] })
  return renderToStaticMarkup(<RouterProvider router={router} />)
}
