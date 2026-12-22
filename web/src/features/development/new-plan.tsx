import { WarningCircle } from '@phosphor-icons/react'
import { useCallback, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { useViewScope } from '../../app/team-scope.js'
import { Button } from '../../ui/button.js'
import { Dialog } from '../../ui/dialog.js'
import { Select } from '../../ui/select.js'
import { DevelopmentRequestError, loadCandidates, type PlanCandidate, requestPlan } from './api.js'
import { developmentMessages } from './messages.js'

const text = developmentMessages.list.create

export const candidateLabel = (person: PlanCandidate) =>
  [person.name, person.teamName].filter(Boolean).join(' · ')

export function createError(error: unknown): string {
  return error instanceof DevelopmentRequestError && error.status === 409 ? text.taken : text.failure
}

export function NewPlanForm({
  candidates,
  onCreated,
  onCancel,
}: {
  candidates: readonly PlanCandidate[]
  onCreated: (planId: string) => void
  onCancel: () => void
}) {
  const [personId, setPersonId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [missing, setMissing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (candidates.length === 0) return <p className="e-muted">{text.none}</p>
  return (
    <form
      className="dv-new"
      noValidate
      onSubmit={async (event) => {
        event.preventDefault()
        if (busy) return
        if (!personId) {
          setMissing(true)
          return
        }
        setBusy(true)
        setError(null)
        try {
          onCreated((await requestPlan(personId)).id)
        } catch (caught) {
          setError(createError(caught))
          setBusy(false)
        }
      }}
    >
      <Select
        label={text.person}
        placeholder={text.placeholder}
        value={personId}
        error={missing && !personId ? text.pick : undefined}
        options={candidates.map((person) => ({ value: person.id, label: candidateLabel(person) }))}
        onChange={(value) => {
          setPersonId(value)
          setMissing(false)
        }}
      />
      {error ? (
        <p className="e-field-error" role="alert">
          <WarningCircle weight="fill" aria-hidden="true" />
          {error}
        </p>
      ) : null}
      <div className="dv-new-actions">
        <Button variant="quiet" disabled={busy} onClick={onCancel}>
          {text.cancel}
        </Button>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? text.busy : text.submit}
        </Button>
      </div>
    </form>
  )
}

function NewPlanBody({ onCreated, onCancel }: { onCreated: (planId: string) => void; onCancel: () => void }) {
  const scope = useViewScope()
  const load = useCallback((signal: AbortSignal) => loadCandidates(signal, scope), [scope])
  const resource = useResource(load)
  if (resource.status === 'loading') return <p className="e-muted">{text.loading}</p>
  if (resource.status === 'error') return <p className="e-field-error">{text.failure}</p>
  return <NewPlanForm candidates={resource.data} onCreated={onCreated} onCancel={onCancel} />
}

export function NewPlanDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated: (planId: string) => void
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={text.title}
      description={text.description}
      className="dv-new-dialog"
    >
      {open ? (
        <NewPlanBody
          onCancel={onClose}
          onCreated={(planId) => {
            onClose()
            onCreated(planId)
          }}
        />
      ) : null}
    </Dialog>
  )
}
