import { useState } from 'react'
import { plural } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { ConfirmPopover } from '../../ui/confirm-popover.js'
import type { TrackReminders } from './visits-api.js'
import { visitsMessages } from './visits-messages.js'

const t = visitsMessages

export function RemindButton({
  label,
  text,
  variant,
  onRemind,
}: {
  label: string
  text: string
  variant?: 'primary'
  onRemind: () => Promise<TrackReminders>
}) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const send = async () => {
    setBusy(true)
    setError(null)
    try {
      const { sent, failed } = await onRemind()
      setNote(
        failed > 0
          ? `${sent > 0 ? `${plural(sent, t.sent)} ` : ''}${plural(failed, t.notFound)}`
          : plural(sent, t.sent),
      )
      setAsking(false)
    } catch {
      setError(t.failed)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <span className="mo-muted vw-note" role="status">
        {note}
      </span>
      {note ? null : (
        <ConfirmPopover
          open={asking}
          onOpenChange={setAsking}
          trigger={
            <Button variant={variant} size="sm">
              {label}
            </Button>
          }
          title={t.remindTitle}
          text={text}
          confirmLabel={t.confirm}
          cancelLabel={t.cancel}
          busy={busy}
          error={error}
          onConfirm={() => void send()}
        />
      )}
    </>
  )
}
