import { useState } from 'react'
import { Button } from '../../ui/button.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import { messages } from './records-messages.js'

export function RemoveButton({
  label,
  title,
  text,
  onRemove,
}: {
  label: string
  title: string
  text: string
  onRemove: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await onRemove()
      setOpen(false)
    } catch {
      setError(messages.failed)
    }
    setBusy(false)
  }
  return (
    <ConfirmPopover
      open={open}
      onOpenChange={setOpen}
      trigger={
        <Button size="sm" variant="tertiary" aria-label={label}>
          {messages.remove}
        </Button>
      }
      title={title}
      text={text}
      confirmLabel={messages.remove}
      cancelLabel={messages.cancel}
      tone="danger"
      busy={busy}
      error={error}
      onConfirm={remove}
    />
  )
}
