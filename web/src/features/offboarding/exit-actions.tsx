import { useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { AlertDialog } from '../../ui/alert-dialog.js'
import { Button } from '../../ui/button.js'
import type { RequestView } from '../admission/api.js'
import { emailOutput, isEmail } from '../admission/emails.js'
import { approveExitPlan, cancelExit, type OffboardingDetails } from './api.js'
import { cutoffOf } from './cutoff.js'
import { messages } from './messages.js'

const t = messages.decide

export function cancelWarnings(
  view: Pick<RequestView, 'steps'>,
  details: Pick<OffboardingDetails, 'asks'> | null,
  name: string,
): string[] {
  const closed = (cutoffOf(view.steps)?.lines ?? []).filter((line) => line.state === 'done')
  const systems = closed.map((line) => messages.cutoff.systems[line.system]).join(' e ')
  const told = view.steps.some((step) => isEmail(step) && emailOutput(step).sentAt)
  const asked = (details?.asks ?? []).some((ask) => ask.own && !ask.cancelledAt)
  return [
    systems ? interpolate(t.suspended, { systems }) : null,
    told ? interpolate(t.toldByEmail, { name }) : null,
    asked ? interpolate(t.alsoAsked, { name }) : null,
  ].filter((line): line is string => line !== null)
}

export function ExitActions({
  view,
  details,
  name,
  canCancel,
  onChanged,
  approve = () => approveExitPlan(view.request.id),
  cancel = () => cancelExit(view.request.id, t.reason),
}: {
  view: RequestView
  details: OffboardingDetails | null
  name: string
  canCancel: boolean
  onChanged: () => void
  approve?: () => Promise<unknown>
  cancel?: () => Promise<unknown>
}) {
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState<'approve' | 'cancel' | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const decides = view.request.status === 'awaiting_plan_approval' && view.canDecidePlan
  if (!decides && !canCancel) return null
  const run = async (what: 'approve' | 'cancel', work: () => Promise<unknown>, failed: string) => {
    setBusy(what)
    setProblem(null)
    try {
      await work()
      setAsking(false)
      onChanged()
    } catch {
      setProblem(failed)
    } finally {
      setBusy(null)
    }
  }
  return (
    <div className="of-decide">
      {canCancel ? (
        <Button
          disabled={busy !== null}
          onClick={() => {
            setProblem(null)
            setAsking(true)
          }}
        >
          {t.cancel}
        </Button>
      ) : null}
      {decides ? (
        <Button
          variant="primary"
          disabled={busy !== null}
          onClick={() => void run('approve', approve, t.approveFailed)}
        >
          {busy === 'approve' ? t.approving : t.approve}
        </Button>
      ) : null}
      {problem && !asking ? (
        <p className="adm-error" role="alert">
          {problem}
        </p>
      ) : null}
      <AlertDialog
        open={asking}
        onOpenChange={setAsking}
        title={interpolate(t.question, { name })}
        text={[t.text, ...cancelWarnings(view, details, name)].join(' ')}
        confirmLabel={busy === 'cancel' ? t.cancelling : t.cancel}
        cancelLabel={t.back}
        tone="danger"
        busy={busy === 'cancel'}
        error={problem}
        onConfirm={() => void run('cancel', cancel, t.failed)}
      />
    </div>
  )
}
