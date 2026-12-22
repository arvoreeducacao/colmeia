import { WarningCircle } from '@phosphor-icons/react'
import { type FormEvent, useState } from 'react'
import { interpolate } from '../../i18n/format.js'
import { Button } from '../../ui/button.js'
import { FieldLabel, FieldNotes, useFieldIds } from '../../ui/field.js'
import { Input } from '../../ui/input.js'
import { DuplicateName, type EntryKind } from './api.js'
import { positionsMessages } from './messages.js'

const t = positionsMessages.dialog

export function nameProblem(error: unknown): string | null {
  if (!(error instanceof DuplicateName)) return null
  const { name, archived, mergedInto } = error.existing
  if (mergedInto) return interpolate(t.duplicateMerged, { name, into: mergedInto })
  return interpolate(archived ? t.duplicateArchived : t.duplicate, { name })
}

export function NameForm({
  kind,
  name: current,
  save,
  onClose,
}: {
  kind: EntryKind
  name: string | null
  save: (name: string) => Promise<void>
  onClose: () => void
}) {
  const [name, setName] = useState(current ?? '')
  const [problem, setProblem] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle')
  const busy = state === 'busy'
  const hint = current === null ? undefined : t.renameHint
  const ids = useFieldIds({ label: t[kind].label, hint, error: problem ?? undefined })
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    const next = name.trim()
    if (next.length < 2) {
      setProblem(t.short)
      return
    }
    if (next === current) {
      onClose()
      return
    }
    setState('busy')
    setProblem(null)
    try {
      await save(next)
      onClose()
    } catch (error) {
      const duplicate = nameProblem(error)
      setProblem(duplicate)
      setState(duplicate ? 'idle' : 'failed')
    }
  }
  return (
    <form className="pos-form" noValidate onSubmit={(event) => void submit(event)}>
      <div className="pos-field">
        <FieldLabel ids={ids} label={t[kind].label} />
        <Input
          id={ids.controlId}
          value={name}
          maxLength={kind === 'position' ? 120 : 40}
          autoComplete="off"
          aria-invalid={problem ? true : undefined}
          aria-describedby={ids.describedBy}
          onChange={(event) => {
            setName(event.target.value)
            setProblem(null)
          }}
        />
        <FieldNotes ids={ids} hint={hint} error={problem ?? undefined} />
      </div>
      {state === 'failed' ? (
        <p className="e-field-error" role="alert">
          <WarningCircle weight="fill" aria-hidden="true" />
          {t.failed}
        </p>
      ) : null}
      <div className="pos-form-actions">
        <Button variant="quiet" disabled={busy} onClick={onClose}>
          {t.cancel}
        </Button>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? t.busy : current === null ? t.create : t.save}
        </Button>
      </div>
    </form>
  )
}
