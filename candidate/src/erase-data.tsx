import { useEffect, useState } from 'react'
import { AlertDialog } from '../../web/src/ui/alert-dialog.js'
import { TrialRequestError, trialApi } from './api.js'
import { eraseCopy, eraseFailure } from './copy.js'

export function EraseData({ token, onErased }: { token: string; onErased: () => void }) {
  const [stored, setStored] = useState(false)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    trialApi
      .storedData(token)
      .then((data) => setStored(data.stored))
      .catch(() => setStored(false))
  }, [token])

  if (!stored) return null

  const erase = async () => {
    setBusy(true)
    setError(null)
    try {
      await trialApi.erase(token)
      onErased()
    } catch (cause) {
      setError(eraseFailure(cause instanceof TrialRequestError ? cause.code : null))
    } finally {
      setBusy(false)
    }
  }

  return (
    <footer className="c-erase">
      <button type="button" className="c-link" onClick={() => setOpen(true)}>
        {eraseCopy.link}
      </button>
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next)
          setError(null)
        }}
        title={eraseCopy.title}
        text={eraseCopy.text}
        confirmLabel={busy ? eraseCopy.busy : eraseCopy.confirm}
        cancelLabel={eraseCopy.cancel}
        busy={busy}
        error={error}
        tone="danger"
        onConfirm={() => void erase()}
      />
    </footer>
  )
}
