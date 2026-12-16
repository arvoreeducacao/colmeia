import { X } from '@phosphor-icons/react'
import { type ReactNode, type SyntheticEvent, useEffect, useId, useRef } from 'react'
import { messages } from './messages.js'

type DialogHandle = Pick<HTMLDialogElement, 'open' | 'close' | 'setAttribute'> & {
  showModal?: () => void
}

export function syncSheet(dialog: DialogHandle, open: boolean): void {
  if (open && !dialog.open) {
    if (typeof dialog.showModal === 'function') dialog.showModal()
    else dialog.setAttribute('open', '')
  }
  if (!open && dialog.open) dialog.close()
}

export function Sheet({
  open,
  title,
  description,
  onClose,
  children,
}: {
  open: boolean
  title: string
  description?: string
  onClose: () => void
  children: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const descriptionId = useId()

  useEffect(() => {
    if (dialog.current) syncSheet(dialog.current, open)
  }, [open])

  useEffect(() => {
    const element = dialog.current
    if (!element) return
    const onBackdrop = (event: globalThis.MouseEvent) => {
      if (event.target === element) onClose()
    }
    element.addEventListener('click', onBackdrop)
    return () => element.removeEventListener('click', onBackdrop)
  }, [onClose])

  const onCancel = (event: SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault()
    onClose()
  }

  return (
    <dialog
      ref={dialog}
      className="e-sheet"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={onCancel}
    >
      {open ? (
        <div className="e-sheet-panel">
          <header className="e-sheet-head">
            <div className="e-sheet-heading">
              <h2 id={titleId} className="e-h2">
                {title}
              </h2>
              {description ? (
                <p id={descriptionId} className="e-sheet-description">
                  {description}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              className="e-sheet-close"
              aria-label={messages.sheet.close}
              title={messages.sheet.close}
              onClick={onClose}
            >
              <X aria-hidden="true" />
            </button>
          </header>
          <div className="e-sheet-body">{children}</div>
        </div>
      ) : null}
    </dialog>
  )
}
