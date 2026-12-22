import { WarningCircle } from '@phosphor-icons/react'
import type { ReactNode } from 'react'
import { Button } from '../../ui/button.js'
import { messages } from './records-messages.js'

export function FormShell({
  busy,
  problem,
  submit,
  onSubmit,
  onCancel,
  children,
}: {
  busy: boolean
  problem: string | null
  submit: string
  onSubmit: () => void
  onCancel: () => void
  children: ReactNode
}) {
  return (
    <form
      className="pp-record-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (!busy) onSubmit()
      }}
    >
      {children}
      {problem ? (
        <p className="e-field-error" role="alert">
          <WarningCircle weight="fill" aria-hidden="true" />
          {problem}
        </p>
      ) : null}
      <div className="pp-form-actions">
        <Button variant="quiet" disabled={busy} onClick={onCancel}>
          {messages.cancel}
        </Button>
        <Button type="submit" variant="primary" disabled={busy}>
          {submit}
        </Button>
      </div>
    </form>
  )
}
