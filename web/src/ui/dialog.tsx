import { X } from '@phosphor-icons/react'
import { Dialog as DialogPrimitive } from 'radix-ui'
import { type ComponentProps, type ReactNode, useLayoutEffect, useRef } from 'react'
import { messages } from './messages.js'

export const DialogRoot = DialogPrimitive.Root
export const DialogTrigger = DialogPrimitive.Trigger
export const DialogPortal = DialogPrimitive.Portal
export const DialogClose = DialogPrimitive.Close

export type DialogSide = 'center' | 'right'

function join(...names: Array<string | false | undefined>): string {
  return names.filter(Boolean).join(' ')
}

export type Focusable = { isConnected: boolean; focus: () => void }

export function focusedElement(doc: { activeElement: unknown } | undefined): Focusable | null {
  const active = doc?.activeElement
  if (!active || typeof active !== 'object') return null
  if (!('focus' in active) || !('isConnected' in active)) return null
  return active as Focusable
}

export function focusBack(opener: Focusable | null): void {
  if (opener?.isConnected) opener.focus()
}

export function DialogOverlay({ className, ...props }: ComponentProps<typeof DialogPrimitive.Overlay>) {
  return <DialogPrimitive.Overlay className={join('e-dialog-overlay', className)} {...props} />
}

export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={join('e-h2', className)} {...props} />
}

export function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={join('e-dialog-description', className)} {...props} />
}

export function DialogHeader({ children }: { children: ReactNode }) {
  return (
    <div className="e-dialog-head">
      <div className="e-dialog-heading">{children}</div>
      <DialogPrimitive.Close
        className="e-dialog-close"
        aria-label={messages.sheet.close}
        title={messages.sheet.close}
      >
        <X aria-hidden="true" />
      </DialogPrimitive.Close>
    </div>
  )
}

export function DialogBody({ children }: { children: ReactNode }) {
  return <div className="e-dialog-body">{children}</div>
}

export function DialogSurface({
  side = 'center',
  className,
  children,
  ...props
}: ComponentProps<typeof DialogPrimitive.Content> & { side?: DialogSide }) {
  return (
    <>
      <DialogOverlay />
      <DialogPrimitive.Content
        className={join('e-dialog', side === 'right' ? 'e-dialog-right' : 'e-dialog-center', className)}
        {...props}
      >
        {children}
      </DialogPrimitive.Content>
    </>
  )
}

export function DialogContent(props: ComponentProps<typeof DialogSurface>) {
  return (
    <DialogPrimitive.Portal>
      <DialogSurface {...props} />
    </DialogPrimitive.Portal>
  )
}

export type DialogProps = {
  open: boolean
  title: string
  description?: string
  onClose: () => void
  children: ReactNode
  side?: DialogSide
  className?: string
}

export function DialogFrame({
  title,
  description,
  children,
  side,
  className,
  onCloseAutoFocus,
}: Omit<DialogProps, 'open' | 'onClose'> & Pick<ComponentProps<typeof DialogSurface>, 'onCloseAutoFocus'>) {
  return (
    <DialogSurface
      side={side}
      className={className}
      onCloseAutoFocus={onCloseAutoFocus}
      {...(description ? {} : { 'aria-describedby': undefined })}
    >
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {description ? <DialogDescription>{description}</DialogDescription> : null}
      </DialogHeader>
      <DialogBody>{children}</DialogBody>
    </DialogSurface>
  )
}

export function Dialog({ open, onClose, ...frame }: DialogProps) {
  const opener = useRef<Focusable | null>(null)

  useLayoutEffect(() => {
    if (open) opener.current = focusedElement(globalThis.document)
  }, [open])

  return (
    <DialogRoot
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <DialogPortal>
        <DialogFrame
          {...frame}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            focusBack(opener.current)
            opener.current = null
          }}
        />
      </DialogPortal>
    </DialogRoot>
  )
}
