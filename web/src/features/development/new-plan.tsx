import { Plus } from '@phosphor-icons/react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useResource } from '../../api/use-resource.js'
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
  const [error, setError] = useState<string | null>(null)
  if (candidates.length === 0) return <p className="e-muted">{text.none}</p>
  return (
    <form
      className="dv-new"
      onSubmit={async (event) => {
        event.preventDefault()
        if (!personId || busy) return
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
        options={candidates.map((person) => ({ value: person.id, label: candidateLabel(person) }))}
        onChange={setPersonId}
      />
      {error ? (
        <p className="e-field-error" role="alert">
          {error}
        </p>
      ) : null}
      <div className="dv-new-actions">
        <Button variant="quiet" disabled={busy} onClick={onCancel}>
          {text.cancel}
        </Button>
        <Button type="submit" variant="primary" disabled={busy || !personId}>
          {busy ? text.busy : text.submit}
        </Button>
      </div>
    </form>
  )
}

function NewPlanBody({ onCreated, onCancel }: { onCreated: (planId: string) => void; onCancel: () => void }) {
  const resource = useResource(loadCandidates)
  if (resource.status === 'loading') return <p className="e-muted">{text.loading}</p>
  if (resource.status === 'error') return <p className="e-field-error">{text.failure}</p>
  return <NewPlanForm candidates={resource.data} onCreated={onCreated} onCancel={onCancel} />
}

export function NewPlanButton() {
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  return (
    <>
      <Button variant="primary" size="sm" onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" />
        {text.open}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={text.title}
        description={text.description}
        className="dv-new-dialog"
      >
        {open ? (
          <NewPlanBody
            onCancel={() => setOpen(false)}
            onCreated={(planId) => {
              setOpen(false)
              navigate(`/development/plans/${planId}`)
            }}
          />
        ) : null}
      </Dialog>
    </>
  )
}
