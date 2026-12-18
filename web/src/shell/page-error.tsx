import { WarningCircle } from '@phosphor-icons/react'
import { Button } from '../ui/button.js'
import { EmptyState } from '../ui/empty-state.js'
import { messages } from './messages.js'

export function PageError() {
  return (
    <div className="e-body" role="alert">
      <EmptyState
        icon={WarningCircle}
        title={messages.pageError.title}
        text={messages.pageError.text}
        action={<Button onClick={() => window.location.reload()}>{messages.pageError.retry}</Button>}
      />
    </div>
  )
}
