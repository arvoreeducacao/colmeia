import { type ReactNode, useEffect, useId, useRef, useState } from 'react'

export function ConfirmDialog({
  title,
  stay,
  confirm,
  busy,
  failureOf,
  onConfirm,
  onClose,
  children,
}: {
  title: string
  stay: string
  confirm: string
  busy: string
  failureOf: (error: unknown) => string
  onConfirm: () => Promise<void>
  onClose: () => void
  children: ReactNode
}) {
  const box = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [sending, setSending] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  useEffect(() => {
    box.current?.showModal()
  }, [])
  const act = async () => {
    setSending(true)
    setFailure(null)
    try {
      await onConfirm()
      onClose()
    } catch (error) {
      setFailure(failureOf(error))
      setSending(false)
    }
  }
  return (
    <dialog
      ref={box}
      className="w-dialog"
      aria-labelledby={titleId}
      onClose={onClose}
      onCancel={(event) => {
        if (sending) event.preventDefault()
      }}
    >
      <h2 id={titleId}>{title}</h2>
      {children}
      {failure ? (
        <p className="c-alert" role="alert">
          {failure}
        </p>
      ) : null}
      <footer>
        <button type="button" className="e-btn e-btn-quiet" onClick={onClose} disabled={sending}>
          {stay}
        </button>
        <button type="button" className="e-btn e-btn-primary" disabled={sending} onClick={() => void act()}>
          {sending ? busy : confirm}
        </button>
      </footer>
    </dialog>
  )
}
