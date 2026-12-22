import { WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, useCallback, useState } from 'react'
import { useResource } from '../../api/use-resource.js'
import { Button } from '../../ui/button.js'
import { Dialog } from '../../ui/dialog.js'
import {
  type CatalogOptions,
  type CorrectionReview,
  correctPlacement,
  type Effects,
  loadCatalogOptions,
  loadPlacement,
  NeedsReview,
  type Placement,
} from './api.js'
import { positionsMessages } from './messages.js'
import { PositionField, pickProblem, SeniorityField, settlePick } from './pick-fields.js'

const t = positionsMessages.correct

export function EffectsList({ effects }: { effects: Effects }) {
  const scoped = (item: { name: string; scope: string | null }) =>
    item.scope ? `${item.name} (${item.scope})` : item.name
  const groups = [
    { label: t.review.accessAdded, items: effects.access.added.map(scoped) },
    { label: t.review.accessRemoved, items: effects.access.removed.map(scoped) },
    { label: t.review.tracksAdded, items: effects.tracks.added.map((track) => track.title) },
    { label: t.review.tracksRemoved, items: effects.tracks.removed.map((track) => track.title) },
  ].filter((group) => group.items.length > 0)
  return (
    <dl className="pos-effects">
      {groups.map((group) => (
        <div key={group.label}>
          <dt>{group.label}</dt>
          <dd>{group.items.join(', ')}</dd>
        </div>
      ))}
    </dl>
  )
}

export function CorrectForm({
  options,
  placement,
  save,
  onClose,
}: {
  options: CatalogOptions
  placement: Placement
  save: (input: Placement & { accepted?: string }) => Promise<void>
  onClose: () => void
}) {
  const [draft, setDraft] = useState<Placement>(placement)
  const [review, setReview] = useState<CorrectionReview | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const change = (patch: Partial<Placement>) => {
    setDraft((current) => ({ ...current, ...patch }))
    setReview(null)
    setProblem(null)
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setProblem(null)
    try {
      const positionId = await settlePick('position', draft.positionId)
      const seniorityId = await settlePick('seniority', draft.seniorityId)
      await save({ positionId, seniorityId, ...(review ? { accepted: review.key } : {}) })
      onClose()
    } catch (error) {
      if (error instanceof NeedsReview) setReview(error.review)
      else setProblem(pickProblem(error, t.failed))
      setBusy(false)
    }
  }
  return (
    <form className="pos-form" noValidate onSubmit={(event) => void submit(event)}>
      <div className="pos-pair">
        <PositionField
          positions={options.positions}
          value={draft.positionId}
          onChange={(positionId) => change({ positionId })}
        />
        <SeniorityField
          seniorities={options.seniorities}
          value={draft.seniorityId}
          onChange={(seniorityId) => change({ seniorityId })}
        />
      </div>
      <p className="e-muted pos-note">{t.note}</p>
      {review ? (
        <section className="pos-review" role="alert">
          <h3 className="e-label">{t.review.title}</h3>
          <EffectsList effects={review.effects} />
          {review.effects.access.added.length + review.effects.access.removed.length > 0 ? (
            <p className="e-muted pos-note">{t.review.note}</p>
          ) : null}
        </section>
      ) : null}
      {problem ? (
        <p className="e-field-error" role="alert">
          <WarningCircle weight="fill" aria-hidden="true" />
          {problem}
        </p>
      ) : null}
      <div className="pos-form-actions">
        <Button variant="quiet" disabled={busy} onClick={onClose}>
          {t.cancel}
        </Button>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? t.busy : review ? t.review.confirm : t.save}
        </Button>
      </div>
    </form>
  )
}

function CorrectBody({
  personId,
  onSaved,
  onClose,
}: {
  personId: string
  onSaved: () => void
  onClose: () => void
}) {
  const load = useCallback(
    (signal: AbortSignal) => Promise.all([loadCatalogOptions(signal), loadPlacement(personId, signal)]),
    [personId],
  )
  const resource = useResource(load)
  if (resource.status === 'loading') return <p className="e-muted">{t.loading}</p>
  if (resource.status === 'error') return <p className="e-field-error">{t.loadFailed}</p>
  const [options, placement] = resource.data
  return (
    <CorrectForm
      options={options}
      placement={placement}
      save={async (input) => {
        await correctPlacement(personId, input)
        onSaved()
      }}
      onClose={onClose}
    />
  )
}

export function CorrectPlacement({ personId, onSaved }: { personId: string; onSaved: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size="sm" variant="tertiary" onClick={() => setOpen(true)}>
        {t.open}
      </Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={t.title} className="pos-dialog">
        {open ? <CorrectBody personId={personId} onSaved={onSaved} onClose={() => setOpen(false)} /> : null}
      </Dialog>
    </>
  )
}
