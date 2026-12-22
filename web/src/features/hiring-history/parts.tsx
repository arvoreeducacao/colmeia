import { CaretRight, ClockCounterClockwise, LockSimple } from '@phosphor-icons/react'
import { Fragment, type ReactNode, useEffect, useState } from 'react'
import { Link } from 'react-router'
import type { Role } from '../../../../src/core/types.js'
import { ApiError } from '../../api/fetch-json.js'
import { useMaybeSession } from '../../session/session-context.js'
import { pageTitle } from '../../shell/page-header.js'
import { ButtonLink } from '../../ui/button.js'
import { EmptyState, ErrorState } from '../../ui/empty-state.js'
import type { HistoryPerson } from './api.js'
import { resultLabel } from './format.js'
import { messages } from './messages.js'

export const historyPath = '/openings/history'

export const personPath = (applicationId: number, jobId: number | null) =>
  jobId === null
    ? `${historyPath}/people/${applicationId}`
    : `${historyPath}/${jobId}/people/${applicationId}`

export const canReadHistory = (roles: readonly Role[]) =>
  roles.some((role) => role === 'people_team' || role === 'admin')

export const canReadResumes = (roles: readonly Role[]) => roles.includes('people_team')

export function useCanReadResumes(): boolean {
  const session = useMaybeSession()
  return session ? canReadResumes(session.roles) : false
}

export function HiringHistoryLink() {
  const session = useMaybeSession()
  if (!session || !canReadHistory(session.roles)) return null
  return (
    <ButtonLink to={historyPath} size="sm">
      <ClockCounterClockwise aria-hidden="true" />
      {messages.title}
    </ButtonLink>
  )
}

export type Crumb = { label: string; to?: string }

export function HistoryHeader({ trail = [], backTo = historyPath }: { trail?: Crumb[]; backTo?: string }) {
  const current = trail.at(-1)?.label ?? messages.title
  const crumbs: Crumb[] = [{ label: messages.title, to: backTo }, ...trail]
  useEffect(() => {
    document.title = pageTitle(current)
  }, [current])
  return (
    <header className="e-top">
      <nav aria-label={messages.breadcrumb} className="rc-crumb">
        <Link className="rc-crumb-link" to="/openings">
          {messages.openings}
        </Link>
        {crumbs.map((crumb, index) => (
          <Fragment key={crumb.to ?? crumb.label}>
            <CaretRight aria-hidden="true" />
            {crumb.to && index < crumbs.length - 1 ? (
              <Link className="rc-crumb-link" to={crumb.to}>
                {crumb.label}
              </Link>
            ) : (
              <span aria-current="page">{crumb.label}</span>
            )}
          </Fragment>
        ))}
      </nav>
    </header>
  )
}

type FailureText = {
  missing: { title: string; text: string }
  error: { title: string; text: string; retry: string }
}

export function HistoryFailure({
  error,
  retry,
  text = messages,
}: {
  error: unknown
  retry?: () => void
  text?: FailureText
}) {
  const status = error instanceof ApiError ? error.status : null
  if (status === 403)
    return <EmptyState icon={LockSimple} title={messages.forbidden.title} text={messages.forbidden.text} />
  if (status === 404)
    return (
      <EmptyState
        icon={ClockCounterClockwise}
        title={text.missing.title}
        text={text.missing.text}
        action={
          <ButtonLink to={historyPath} size="sm">
            {messages.back}
          </ButtonLink>
        }
      />
    )
  return <ErrorState {...text.error} onRetry={retry ?? (() => window.location.reload())} />
}

export function Result({ person }: { person: Pick<HistoryPerson, 'status' | 'reason'> }): ReactNode {
  if (person.status !== 'hired') return <span className="e-muted">{resultLabel(person)}</span>
  return (
    <span className="hh-hired">
      <span className="e-dot ok" aria-hidden="true" />
      {resultLabel(person)}
    </span>
  )
}

export function useSettled(value: string, delay = 250): string {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    if (value === settled) return
    const timer = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(timer)
  }, [value, settled, delay])
  return settled
}
