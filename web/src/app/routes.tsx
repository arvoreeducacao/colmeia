import { type RouteObject, redirect } from 'react-router'
import { signInPageFor } from '../session/session-end.js'
import { Home } from '../shell/home.js'
import { NotFound } from '../shell/not-found.js'
import { PageError } from '../shell/page-error.js'
import { Shell } from '../shell/shell.js'
import { SignInPage } from '../sign-in/sign-in-page.js'
import type { Feature } from './feature.js'

function publicRoutes(features: readonly Feature[]): RouteObject[] {
  return features.flatMap((feature) => feature.publicRoutes ?? [])
}

export function signedInRoutes(features: readonly Feature[]): RouteObject[] {
  return [
    { path: '/sign-in', loader: () => redirect('/') },
    ...publicRoutes(features),
    {
      element: <Shell features={features} />,
      children: [
        {
          errorElement: <PageError />,
          children: [
            { index: true, element: <Home features={features} /> },
            ...features.flatMap((feature) => feature.routes),
            { path: '*', element: <NotFound /> },
          ],
        },
      ],
    },
  ]
}

export function signedOutRoutes(features: readonly Feature[] = []): RouteObject[] {
  return [
    { path: '/sign-in', element: <SignInPage /> },
    ...publicRoutes(features),
    { path: '*', loader: ({ request }) => redirect(signInPageFor(new URL(request.url))) },
  ]
}
