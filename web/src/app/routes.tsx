import { type RouteObject, redirect } from 'react-router'
import { Home } from '../shell/home.js'
import { NotFound } from '../shell/not-found.js'
import { Shell } from '../shell/shell.js'
import { SignInPage } from '../sign-in/sign-in-page.js'
import type { Feature } from './feature.js'

export function signedInRoutes(features: readonly Feature[]): RouteObject[] {
  return [
    { path: '/sign-in', loader: () => redirect('/') },
    {
      element: <Shell features={features} />,
      children: [
        { index: true, element: <Home /> },
        ...features.flatMap((feature) => feature.routes),
        { path: '*', element: <NotFound /> },
      ],
    },
  ]
}

export function signedOutRoutes(): RouteObject[] {
  return [
    { path: '/sign-in', element: <SignInPage /> },
    { path: '*', loader: ({ request }) => redirect(`/sign-in${new URL(request.url).search}`) },
  ]
}
