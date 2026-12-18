import { Compass } from '@phosphor-icons/react'
import { ButtonLink } from '../ui/button.js'
import { EmptyState } from '../ui/empty-state.js'
import { messages } from './messages.js'
import { PageHeader } from './page-header.js'

export function NotFound() {
  return (
    <>
      <PageHeader title={messages.notFound.title} />
      <div className="e-body">
        <EmptyState
          icon={Compass}
          title={messages.notFound.text}
          action={<ButtonLink to="/">{messages.notFound.back}</ButtonLink>}
        />
      </div>
    </>
  )
}
