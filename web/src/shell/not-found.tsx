import { Compass } from '@phosphor-icons/react'
import { ButtonLink } from '../ui/button.js'
import { messages } from './messages.js'
import { PageHeader } from './page-header.js'

export function NotFound() {
  return (
    <>
      <PageHeader title={messages.notFound.title} />
      <div className="e-body">
        <div className="e-empty">
          <Compass className="e-empty-icon" aria-hidden="true" />
          <p className="e-muted">{messages.notFound.text}</p>
          <ButtonLink to="/">{messages.notFound.back}</ButtonLink>
        </div>
      </div>
    </>
  )
}
