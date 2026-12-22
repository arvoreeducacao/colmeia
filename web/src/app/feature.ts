import type { ComponentType } from 'react'
import type { RouteObject } from 'react-router'
import type { Session } from '../session/session.js'
import type { NavSlot } from '../shell/nav.js'

export type NavEntry = {
  slot: NavSlot
  to: string
  also?: readonly string[]
  visible?: (session: Session) => boolean
  useBadge?: () => number | undefined
  strongBadge?: boolean
  useVisible?: () => boolean
}

export type Feature = {
  id: string
  routes: RouteObject[]
  publicRoutes?: RouteObject[]
  nav?: NavEntry[]
  homeNotice?: ComponentType
  homeRedirect?: (search: string) => string | null
}
