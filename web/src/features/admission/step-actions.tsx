import { useState } from 'react'
import { Button } from '../../ui/button.js'
import { runStep, type StepCommand, type StepView } from './api.js'
import { messages } from './messages.js'
import { handoffDraft } from './view.js'

const text = messages.step

const finishedByPeopleTeam: ReadonlySet<string> = new Set(['send_contract'])

export function commandsOf(step: StepView): StepCommand[] {
  if (step.status === 'awaiting_approval' && step.canDecide) return ['approve']
  if (step.status === 'failed' && step.canAct) return ['retry']
  if (handoffDraft(step) && step.canDecide) return ['complete']
  if (
    step.status === 'waiting' &&
    (step.owner !== 'agent' || finishedByPeopleTeam.has(step.definition.action ?? '')) &&
    step.canAct
  )
    return ['complete']
  return []
}

function label(step: StepView, command: StepCommand): string {
  if (command === 'retry') return text.retry
  if (command === 'complete') return text.complete
  if (step.definition.action === 'draft_record') return text.approveRecord
  if (step.definition.action === 'request_documents') return text.approveDocuments
  return text.approve
}

export const leadsDecision = (step: StepView) =>
  commandsOf(step).some((command) => command === 'approve' || (command === 'complete' && handoffDraft(step)))

export function StepActions({
  requestId,
  step,
  onChanged,
  lead = false,
  approveLabel,
  beforeApprove,
}: {
  requestId: string
  step: StepView
  onChanged: () => void
  lead?: boolean
  approveLabel?: string
  beforeApprove?: () => Promise<void>
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const commands = commandsOf(step)
  if (commands.length === 0) return null
  const run = async (command: StepCommand) => {
    setBusy(true)
    setFailed(false)
    try {
      if (command === 'approve') await beforeApprove?.()
      await runStep(requestId, step.key, command)
      onChanged()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="adm-step-actions">
      {commands.map((command) => (
        <Button
          key={command}
          size="sm"
          variant={
            lead && (command === 'approve' || (command === 'complete' && handoffDraft(step)))
              ? 'primary'
              : 'default'
          }
          disabled={busy}
          onClick={() => void run(command)}
        >
          {busy ? text.working : command === 'approve' && approveLabel ? approveLabel : label(step, command)}
        </Button>
      ))}
      {failed ? (
        <p className="adm-error" role="alert">
          {text.failed}
        </p>
      ) : null}
    </div>
  )
}
