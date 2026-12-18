import { AlertDialog as AlertPrimitive } from 'radix-ui'
import type { ReactNode } from 'react'
import { Button } from './button.js'

export function AlertDialog({
  open,
  onOpenChange,
  title,
  text,
  children,
  confirmLabel,
  cancelLabel,
  busy = false,
  error = null,
  tone,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  text: string
  children?: ReactNode
  confirmLabel: string
  cancelLabel: string
  busy?: boolean
  error?: string | null
  tone?: 'danger'
  onConfirm: () => void
}) {
  return (
    <AlertPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next)
      }}
    >
      <AlertPrimitive.Portal>
        <AlertPrimitive.Overlay className="e-dialog-overlay" />
        <AlertPrimitive.Content className="e-dialog e-dialog-center e-alert">
          <AlertPrimitive.Title className="e-alert-title">{title}</AlertPrimitive.Title>
          <AlertPrimitive.Description className="e-alert-text">{text}</AlertPrimitive.Description>
          {children}
          {error ? (
            <p className="e-field-error" role="alert">
              {error}
            </p>
          ) : null}
          <div className="e-confirm-actions">
            <AlertPrimitive.Cancel asChild>
              <Button size="sm" disabled={busy}>
                {cancelLabel}
              </Button>
            </AlertPrimitive.Cancel>
            <Button
              variant="primary"
              size="sm"
              className={tone === 'danger' ? 'is-danger' : undefined}
              disabled={busy}
              onClick={onConfirm}
            >
              {confirmLabel}
            </Button>
          </div>
        </AlertPrimitive.Content>
      </AlertPrimitive.Portal>
    </AlertPrimitive.Root>
  )
}
