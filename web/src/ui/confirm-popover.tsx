import { Popover } from 'radix-ui'
import { type ReactElement, useId, useRef } from 'react'
import { Button } from './button.js'

export function ConfirmPopover({
  open,
  onOpenChange,
  trigger,
  title,
  text,
  confirmLabel,
  cancelLabel,
  busy = false,
  error = null,
  aside,
  tone,
  align = 'end',
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  trigger: ReactElement
  title: string
  text: string
  confirmLabel: string
  cancelLabel: string
  busy?: boolean
  error?: string | null
  aside?: string
  tone?: 'danger'
  align?: 'start' | 'end'
  onConfirm: () => void
}) {
  const titleId = useId()
  const textId = useId()
  const box = useRef<HTMLDivElement>(null)
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next)
      }}
    >
      <Popover.Trigger asChild>{trigger}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          ref={box}
          role="alertdialog"
          aria-labelledby={titleId}
          aria-describedby={textId}
          align={align}
          sideOffset={6}
          collisionPadding={8}
          className="e-pop e-confirm"
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            box.current?.querySelector<HTMLElement>('[data-focus="cancel"]')?.focus()
          }}
        >
          <b id={titleId}>{title}</b>
          <p id={textId} className="e-muted">
            {text}
          </p>
          {aside ? <p className="e-muted">{aside}</p> : null}
          {error ? (
            <p className="e-field-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="e-confirm-actions">
            <Button data-focus="cancel" size="sm" disabled={busy} onClick={() => onOpenChange(false)}>
              {cancelLabel}
            </Button>
            <Button
              data-focus="confirm"
              variant="primary"
              size="sm"
              className={tone === 'danger' ? 'is-danger' : undefined}
              disabled={busy}
              onClick={onConfirm}
            >
              {confirmLabel}
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
